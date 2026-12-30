import assert from "node:assert/strict";
import {mkdir, readFile} from "node:fs/promises";
import {chromium, expect} from "@playwright/test";

const dir = "artifacts/dmr";
await mkdir(dir, {recursive: true});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome"
});
try {
  const page = await browser.newPage({
    serviceWorkers: "block",
    viewport: {width: 1440, height: 1120}
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let intercepted = false;
  // Keep the USB queue, capture and decoder workers and browser audio path.
  await page.route(
    "**/node_modules/.vite/deps/@jtarrio_webrtlsdr_rtlsdr__js.js*",
    (route) => {
      intercepted = true;
      return route.fulfill({
        contentType: "text/javascript",
        body: "export class RTL2832U_Provider { async get(){return window.makeRadio()} }"
      });
    }
  );
  await page.addInitScript(
    (v) => {
      localStorage.setItem("spectrum-show-rf-plots", "false");
      localStorage.setItem(
        "spectrum-settings",
        JSON.stringify({
          decoder: "dmr",
          center: 438400000,
          channel: 438500000,
          bandwidth: 12500
        })
      );
      window.phase = "idle";
      window.tunes = [];
      window.makeRadio = async () => {
        const {DmrSignal} = await import("/src/dmr/fixtures.ts");
        const first = v.left.flatMap((b) => [b, v.busy[1]]);
        const second = v.right.flatMap((b) => [v.busy[0], b]);
        let center;
        let deadline;
        let phase;
        let signals;
        const noop = async () => {};
        return {
          setSampleRate: async (rate) => rate,
          setCenterFrequency: async (hz) => {
            center = hz;
            window.tunes.push(hz);
          },
          setFrequencyCorrection: noop,
          setGain: noop,
          enableBiasTee: noop,
          resetBuffer: async () => {
            deadline = undefined;
          },
          close: noop,
          readSamples(count) {
            deadline =
              Math.max(deadline ?? 0, performance.now()) + count / 2400;
            return new Promise((resolve) =>
              setTimeout(
                () => {
                  const remote = center > 442000000;
                  let state;
                  if (window.phase === "survey") {
                    if (remote) {
                      state = "remote";
                    } else {
                      state = "calls";
                    }
                  } else if (window.phase === "request" && !remote) {
                    state = "calls";
                  } else {
                    state = window.phase;
                  }
                  if (state !== phase) {
                    phase = state;
                    if (phase !== "calls" && !Object.hasOwn(v, phase)) {
                      throw Error("Unknown DMR fixture phase");
                    }
                    const {[phase]: signal} = v;
                    signals = (
                      phase === "calls" ? [first, second] : [signal]
                    ).map((a) => new DmrSignal(a));
                  }
                  let data = signals[0].process(
                    center,
                    count,
                    remote ? 445500000 : 438500000
                  );
                  if (signals[1]) {
                    const other = signals[1].process(center, count, 438800000);
                    data = data.map((value, i) => (value + other.at(i)) / 2);
                  }
                  resolve({data: data.buffer});
                },
                Math.max(0, deadline - performance.now())
              )
            );
          }
        };
      };
      const Native = window.AudioContext;
      window.AudioContext = class extends Native {
        createGain() {
          const gain = super.createGain();
          const a = this.createAnalyser();
          a.fftSize = 4096;
          a.smoothingTimeConstant = 0;
          gain.connect(a);
          window.tones = () => {
            const bins = new Float32Array(a.frequencyBinCount);
            a.getFloatFrequencyData(bins);
            return [1000, 1500].map(
              (hz) => bins[Math.round((hz * a.fftSize) / this.sampleRate)] > -75
            );
          };
          return gain;
        }
      };
    },
    JSON.parse(await readFile("scripts/dmr-capacity.json", "utf8"))
  );
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  assert(
    intercepted,
    "Requires Vite development server, never open real hardware"
  );
  const cap = page.getByLabel("Capacity Plus trunking", {exact: true});
  const now = page.getByRole("table", {name: "Active DMR channels"});
  const history = page.getByRole("table", {name: "Recent DMR calls"});
  const phase = (state) => page.evaluate((s) => (window.phase = s), state);
  const tones = () => page.evaluate(() => window.tones?.());
  const step = async (rest) =>
    expect(cap.getByTestId("dmr-control")).toContainText("LSN " + rest + " ·", {
      timeout: 9000
    });
  await page
    .getByRole("button", {name: "Connect RTL-SDR", exact: true})
    .click();
  await expect(cap).toContainText("Detected", {timeout: 15000});
  // Listen before learning anything about repeater numbering. The third
  // frequency is outside the window and must not trigger a hardware hop.
  const monitor = page.locator(".dmr-monitor");
  const additional = monitor.getByLabel("Additional frequencies (MHz)");
  await monitor.locator("summary").press("Enter");
  await additional.fill("438.8, 438.5000\n445.5 MHz");
  await monitor.getByRole("button", {name: "Apply frequencies"}).click();
  await expect(monitor).toContainText("2 of 3 in capture");
  await expect(monitor).toContainText("Outside capture · 445.5000 MHz");
  await page.getByRole("button", {name: "Play audio", exact: true}).click();
  await phase("calls");
  await expect.poll(tones, {timeout: 8000}).toEqual([true, true]);
  await expect(now).not.toContainText("LSN");
  await expect(now.locator("tbody tr")).toHaveCount(4);
  await expect(
    now.getByRole("row").filter({hasText: "438.5000 MHz · Slot 1"})
  ).toContainText("TG 42");
  await expect(history).toContainText("438.8000 MHz · Slot 2");
  const solo = now.getByLabel("Solo 438.8000 MHz · slot 2");
  await solo.click();
  await expect.poll(tones).toEqual([false, true]);
  await solo.click();
  await expect.poll(tones).toEqual([true, true]);
  for (const width of [390, 580, 581, 1440]) {
    await page.setViewportSize({width, height: 1000});
    await monitor.screenshot({path: dir + "/monitor-" + width + ".png"});
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    );
  }
  await page.getByRole("button", {name: "Pause audio", exact: true}).click();
  await phase("remote");
  await step(5);
  assert(
    (await page.evaluate(() => window.tunes)).every((f) => f === 438400000)
  );
  await phase("idle");
  await step(1);
  await monitor.locator("summary").click();
  await cap.locator("summary").click();
  await expect(
    cap.getByRole("button", {name: "Use 438.5000 for R1"})
  ).toBeVisible();
  const discover = cap.getByRole("button", {name: "Discover channel plan"});
  await discover.click();
  const start = cap.getByRole("button", {name: "Start scan"});
  const downlinks = cap.getByLabel("Candidate downlinks (MHz)");
  await downlinks.fill("445.5");
  await phase("remote");
  await start.click();
  await expect(cap).toContainText("R3 · CC 3 · Low", {timeout: 8000});
  await cap.getByRole("button", {name: "Stop scan"}).click();
  await expect(start).toBeEnabled();
  assert.equal(await page.evaluate(() => window.tunes.at(-1)), 438400000);
  await expect(cap.getByLabel("Repeater 3 downlink MHz")).toHaveValue("");
  // Include a silent lower downlink so receiver indices differ from the
  // site numbering, a duplicate and a rest beacon in a second RF window.
  await phase("survey");
  await downlinks.fill("438.8000 MHz, 438.5\n438.5 438.2 445.5");
  await cap.getByLabel("Listen per window").selectOption("10");
  await start.click();
  await expect(cap).toContainText("R1 · CC 3 · High", {timeout: 8500});
  await expect(cap).toContainText("R2 · CC 3 · High");
  await expect(cap).toContainText("Window 2 of 2", {timeout: 15000});
  await expect(cap).toContainText("Scan complete", {timeout: 16000});
  await expect(cap).toContainText("No valid DMR heard");
  await expect(cap).toContainText("R3 · CC 3 · Low");
  await expect(cap.locator(".dmr-discovery .dmr-map-list > div")).toHaveCount(
    4
  );
  await expect(cap).toContainText("Last TG 42 on LSN 1");
  await expect(cap).toContainText("Last TG 7 on LSN 4");
  await cap.getByRole("checkbox", {name: /R1 · CC 3/}).check();
  await cap.getByRole("checkbox", {name: /R2 · CC 3/}).check();
  await cap.getByRole("checkbox", {name: /R3 · CC 3/}).check();
  await cap.getByLabel("Repeater 1 downlink MHz").fill("432.1");
  await expect(
    cap.getByRole("button", {name: "Use selected mappings"})
  ).toBeDisabled();
  await cap.getByLabel("Repeater 1 downlink MHz").fill("");
  await cap.getByRole("button", {name: "Use selected mappings"}).click();
  await expect(cap.getByLabel("Repeater 1 downlink MHz")).toHaveValue(
    "438.5000"
  );
  await expect(cap.getByLabel("Repeater 2 downlink MHz")).toHaveValue(
    "438.8000"
  );
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("spectrum-settings"))
  );
  assert.equal(saved.center, 438400000);
  assert.equal(saved.dmrScan, undefined);
  assert.equal(saved.dmr.capacity, undefined);
  assert.deepEqual(saved.dmr.channels, [438800000, 445500000]);
  await cap.screenshot({path: dir + "/discover.png"});
  await page.setViewportSize({width: 390, height: 900});
  await cap.screenshot({path: dir + "/discover-mobile.png"});
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  );
  await page.setViewportSize({width: 1440, height: 1120});
  await phase("idle");
  await page.evaluate(() => (window.tunes = []));
  await expect(cap.getByLabel("Repeater 3 downlink MHz")).toHaveValue(
    "445.5000"
  );
  await cap.getByRole("button", {name: "Apply channel plan"}).click();
  await expect(cap).toContainText("Following", {timeout: 10000});
  await expect(monitor).toContainText("Paused for Capacity Plus");
  await expect(additional).toBeDisabled();
  await step(1);
  await page.getByRole("button", {name: "Play audio", exact: true}).click();
  await phase("calls");
  await step(3);
  await expect.poll(tones, {timeout: 8000}).toEqual([true, true]);
  await expect(now).toContainText("LSN 4");
  await expect(now).toContainText("TG 7");
  await expect(now).toContainText("TG 42");
  await page.setViewportSize({width: 390, height: 900});
  if (!(await cap.locator("details").evaluate((n) => n.open))) {
    await cap.locator("summary").click();
  }
  await cap.screenshot({path: dir + "/capacity-mobile.png"});
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  );
  await page.setViewportSize({width: 1440, height: 1120});
  await cap.screenshot({path: dir + "/capacity.png"});
  assert(
    (await page.evaluate(() => window.tunes)).every((f) => f === 438400000)
  );
  await phase("remote");
  await step(5);
  await expect(cap.getByTestId("dmr-control")).toContainText("445.5000 MHz", {
    timeout: 8500
  });
  await expect(history).toContainText("TG 42");
  await phase("request");
  await step(3);
  await expect.poll(tones, {timeout: 8000}).toEqual([true, true]);
  await expect(cap).toContainText("LSN 1 → LSN 3 → LSN 5 → LSN 3");
  await phase("moved");
  await expect(now.locator('[data-state="playing"]')).toHaveCount(0);
  const tunes = await page.evaluate(() => window.tunes);
  console.log("Capacity Plus receiver centers", tunes);
  assert(tunes.at(-1) < 440000000 && tunes.some((h) => h > 442000000));
  assert.deepEqual(errors, []);
} catch (e) {
  const [page] = browser.contexts()[0].pages();
  console.error(
    await page
      .locator(".dmr-capacity")
      .innerText({timeout: 2000})
      .catch(() => ""),
    errors,
    await page.evaluate(() => ({
      body: document.body.innerText.slice(0, 1700),
      tunes: window.tunes
    }))
  );
  throw e;
} finally {
  await browser.close();
}

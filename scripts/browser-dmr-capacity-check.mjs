import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const dir = "artifacts/dmr";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
});
try {
  const page = await browser.newPage({
    serviceWorkers: "block",
    viewport: { width: 1440, height: 1120 },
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
        body: "export class RTL2832U_Provider { async get(){return window.makeRadio()} }",
      });
    },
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
          bandwidth: 12500,
        }),
      );
      window.phase = "idle";
      window.tunes = [];
      window.makeRadio = async () => {
        const { DmrSignal } = await import("/src/dmr/fixtures.ts");
        const first = v.left.flatMap((b) => [b, v.busy[1]]);
        const second = v.right.flatMap((b) => [v.busy[0], b]);
        let center, deadline, phase, signals;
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
                  const state =
                    window.phase === "request" && !remote
                      ? "calls"
                      : window.phase;
                  if (state !== phase) {
                    phase = state;
                    signals = (
                      phase === "calls" ? [first, second] : [v[phase]]
                    ).map((a) => new DmrSignal(a));
                  }
                  const data = signals[0].process(
                    center,
                    count,
                    remote ? 445500000 : 438500000,
                  );
                  if (signals[1]) {
                    const other = signals[1].process(center, count, 438800000);
                    for (let i = 0; i < data.length; i++)
                      data[i] = (data[i] + other[i]) / 2;
                  }
                  resolve({ data: data.buffer });
                },
                Math.max(0, deadline - performance.now()),
              ),
            );
          },
        };
      };
      const Native = window.AudioContext;
      window.AudioContext = class extends Native {
        createGain() {
          const gain = super.createGain(),
            a = this.createAnalyser();
          a.fftSize = 4096;
          a.smoothingTimeConstant = 0;
          gain.connect(a);
          window.tones = () => {
            const bins = new Float32Array(a.frequencyBinCount);
            a.getFloatFrequencyData(bins);
            return [1000, 1500].map(
              (hz) =>
                bins[Math.round((hz * a.fftSize) / this.sampleRate)] > -75,
            );
          };
          return gain;
        }
      };
    },
    JSON.parse(await readFile("scripts/dmr-capacity.json", "utf8")),
  );
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  assert(
    intercepted,
    "Requires Vite development server, never open real hardware",
  );
  const cap = page.getByLabel("Capacity Plus trunking", { exact: true });
  const now = page.getByRole("table", { name: "Active DMR channels" });
  const history = page.getByRole("table", { name: "Recent DMR calls" });
  const phase = (state) => page.evaluate((s) => (window.phase = s), state);
  const tones = () => page.evaluate(() => window.tones?.());
  const step = async (rest) =>
    expect(cap.getByTestId("dmr-control")).toContainText("LSN " + rest + " ·", {
      timeout: 9000,
    });
  await page
    .getByRole("button", { name: "Connect RTL-SDR", exact: true })
    .click();
  await expect(cap).toContainText("Detected", { timeout: 15000 });
  await cap.locator("summary").click();
  await cap.getByRole("button", { name: "Use 438.5000 for R1" }).click();
  await cap.getByLabel("Repeater 2 downlink MHz").fill("438.8");
  await cap.getByLabel("Repeater 3 downlink MHz").fill("445.5");
  await cap.getByRole("button", { name: "Apply channel plan" }).click();
  await expect(cap).toContainText("Following", { timeout: 10000 });
  await step(1);
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await phase("calls");
  await step(3);
  await expect.poll(tones, { timeout: 8000 }).toEqual([true, true]);
  await expect(now).toContainText("LSN 4");
  await expect(now).toContainText("TG 7");
  await expect(now).toContainText("TG 42");
  await page.setViewportSize({ width: 390, height: 900 });
  if (!(await cap.locator("details").evaluate((n) => n.open)))
    await cap.locator("summary").click();
  await cap.screenshot({ path: dir + "/capacity-mobile.png" });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1440, height: 1120 });
  await cap.screenshot({ path: dir + "/capacity.png" });
  assert(
    (await page.evaluate(() => window.tunes)).every((f) => f === 438400000),
  );
  await phase("remote");
  await step(5);
  await expect(cap.getByTestId("dmr-control")).toContainText("445.5000 MHz", {
    timeout: 8500,
  });
  await expect(history).toContainText("TG 42");
  await phase("request");
  await step(3);
  await expect.poll(tones, { timeout: 8000 }).toEqual([true, true]);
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
    await page.evaluate(() => ({
      body: document.body.innerText.slice(0, 1700),
      tunes: window.tunes,
    })),
  );
  throw e;
} finally {
  await browser.close();
}

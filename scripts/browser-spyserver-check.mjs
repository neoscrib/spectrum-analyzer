import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {resolve} from "node:path";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {chromium, expect} from "@playwright/test";

await mkdir("artifacts", {recursive: true});
const fixture = spawn(
  "go",
  ["test", "-run", "^TestSpyServerBrowserFixture$", "-v", "-timeout=3m"],
  {
    cwd: "backend",
    env: {
      ...process.env,
      SPYSERVER_BROWSER_FIXTURE: "1",
      SPYSERVER_STATIC_DIR: resolve("dist")
    },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"]
  }
);
let output = "";
let browser;
try {
  const {app, target} = await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error(`SpyServer fixture did not start: ${output}`)),
      20000
    );
    fixture.stdout.on("data", (data) => {
      output += data;
      const match = output.match(/SPYSERVER_FIXTURE (\{[^\n]+\})/);
      if (match) {
        clearTimeout(timer);
        resolve(JSON.parse(match[1]));
      }
    });
    fixture.stderr.on("data", (data) => {
      output += data;
    });
    fixture.on("exit", () => {
      clearTimeout(timer);
      reject(Error(output));
    });
  });
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
    headless: true
  });
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: {width: 1440, height: 1120}
  });
  await context.addInitScript(
    ({target}) => {
      localStorage.setItem(
        "spectrum-settings",
        JSON.stringify({
          decoder: "nfm",
          center: 100000000,
          channel: 100100000,
          bandwidth: 12500,
          gain: 12,
          ppm: 0,
          squelch: null,
          span: 600000
        })
      );
      localStorage.setItem(
        "spectrum-source",
        JSON.stringify({
          kind: "spyserver",
          url: target,
          args: "",
          spyBandwidth: 0
        })
      );
      const Audio = window.AudioContext;
      window.AudioContext = class extends Audio {
        createGain() {
          const gain = super.createGain();
          const analyzer = this.createAnalyser();
          analyzer.fftSize = 8192;
          gain.connect(analyzer);
          window.__spyAudio = {analyzer, rate: this.sampleRate};
          return gain;
        }
      };
      window.__spy = {frames: 0, samples: 0};
      const Worker = window.Worker;
      window.Worker = class extends Worker {
        constructor(...args) {
          super(...args);
          this.addEventListener("message", ({data}) => {
            if (data.type === "processed") {
              window.__spy.frames++;
              window.__spy.samples += data.samples;
            }
          });
        }
      };
    },
    {target}
  );
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(app);
  await expect(page.getByLabel("Radio source", {exact: true})).toHaveValue(
    "spyserver"
  );
  await page
    .getByRole("button", {name: "Connect SpyServer", exact: true})
    .click();
  await expect(
    page.getByText("SpyServer · RTL-SDR connected", {exact: true})
  ).toBeVisible({timeout: 15000});
  await expect(page.getByTestId("receiver-format")).toContainText("0.300 MSPS");
  const center = page.getByLabel("CENTER FREQUENCY", {exact: true});
  await expect(center).toHaveAttribute("min", "26.35");
  await expect(
    page.getByLabel("SpyServer address", {exact: true})
  ).toBeDisabled();
  await page.getByRole("button", {name: "Play audio", exact: true}).click();
  const probe = () =>
    page.evaluate(() => {
      const audio = window.__spyAudio;
      if (!audio) {
        return {rms: 0, frequency: 0};
      }
      const bins = new Float32Array(audio.analyzer.frequencyBinCount);
      const pcm = new Float32Array(audio.analyzer.fftSize);
      audio.analyzer.getFloatFrequencyData(bins);
      audio.analyzer.getFloatTimeDomainData(pcm);
      let peak = 1;
      for (let i = 2; i < bins.length; i++) {
        if (bins.at(i) > bins.at(peak)) {
          peak = i;
        }
      }
      return {
        rms: Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length),
        frequency: (peak * audio.rate) / audio.analyzer.fftSize
      };
    });
  await expect
    .poll(async () => (await probe()).rms, {timeout: 15000})
    .toBeGreaterThan(0.005);
  const initial = await probe();
  assert(Math.abs(initial.frequency - 1000) < 10, JSON.stringify(initial));
  await expect(center).toHaveAttribute("min", "0.33", {timeout: 10000});
  assert((await probe()).rms > 0.005, "Limit updates interrupted audio");
  await page.getByLabel("Gain index", {exact: true}).fill("13");
  await page
    .getByRole("button", {name: "Apply RF settings", exact: true})
    .click();
  await expect(page.getByTestId("applied-rf-settings")).toContainText(
    "13 index"
  );
  await expect
    .poll(async () => (await probe()).rms, {timeout: 10000})
    .toBeGreaterThan(0.005);
  await page.getByLabel("CENTER FREQUENCY", {exact: true}).fill("100.0400");
  await page.getByRole("button", {name: "Tune", exact: true}).click();
  await expect
    .poll(async () => (await probe()).rms, {timeout: 10000})
    .toBeGreaterThan(0.005);
  assert(Math.abs((await probe()).frequency - 1000) < 10);
  await expect(page.getByRole("alert")).not.toBeVisible();
  await page.getByLabel("Recording format").selectOption("iq");
  await page
    .getByLabel("Save destination", {exact: true})
    .selectOption("download");
  await page.getByLabel("Recording duration", {exact: true}).selectOption("2");
  await page.getByRole("button", {name: "Record IQ", exact: true}).click();
  await expect(page.getByTestId("iq-recording-status")).toHaveText(
    "Ready to download",
    {timeout: 10000}
  );
  const downloaded = page.waitForEvent("download");
  await page
    .getByRole("button", {name: "Download SigMF metadata", exact: true})
    .click();
  await (await downloaded).saveAs("artifacts/spyserver-recording.sigmf-meta");
  const metadata = JSON.parse(
    await readFile("artifacts/spyserver-recording.sigmf-meta", "utf8")
  );
  assert.equal(metadata.global["core:sample_rate"], 2400000);
  assert.equal(metadata.global["spectrum:receiver"].nativeRate, 300000);
  assert.equal(metadata.global["spectrum:receiver"].gain.unit, "index");
  assert.match(metadata.global["core:description"], /13 index/);
  await center.fill("7.2000");
  await page.getByRole("button", {name: "Tune", exact: true}).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem("spectrum-settings")).center
      )
    )
    .toBe(7200000);
  await expect(page.getByRole("alert")).not.toBeVisible();
  await page
    .locator(".receiver-panel")
    .screenshot({path: "artifacts/spyserver-receiver.png"});
  await page.getByRole("button", {name: "Stop receiver", exact: true}).click();
  await expect(
    page.getByRole("button", {name: "Connect SpyServer", exact: true})
  ).toBeVisible();
  await center.fill("0.1000");
  assert(await center.evaluate((input) => input.validity.valid));
  await center.fill("7.2000");
  await page.setViewportSize({width: 393, height: 851});
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  );
  await page
    .locator(".receiver-panel")
    .screenshot({path: "artifacts/spyserver-receiver-mobile.png"});
  assert.deepEqual(errors, []);
  const result = {
    generatedIQ: true,
    nativeRate: 300000,
    captureRate: 2400000,
    tone: initial.frequency,
    rms: initial.rms,
    retune: true,
    liveTuningLimits: true,
    hfTuning: true,
    gainIndex: true,
    mobile: true,
    errors
  };
  await writeFile(
    "artifacts/spyserver-browser.json",
    JSON.stringify(result, null, 2)
  );
  console.log("SpyServer browser passed:", result);
} finally {
  if (browser) {
    await browser.close();
  }
  try {
    if (fixture.pid !== undefined) {
      process.kill(-fixture.pid, "SIGTERM");
    }
  } catch {}
}

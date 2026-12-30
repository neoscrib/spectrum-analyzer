import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {chromium, expect} from "@playwright/test";

const dir = "artifacts/nxdn";
await mkdir(dir, {recursive: true});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome"
});
const page = await browser.newPage({
  serviceWorkers: "block",
  viewport: {width: 1440, height: 1120},
  hasTouch: true
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(12000);
const panel = page.getByLabel("NXDN reception", {exact: true});
const button = (name) => page.getByRole("button", {name, exact: true});
const recent = panel.getByRole("table", {name: "Recent NXDN calls"});
const now = panel.getByRole("table", {name: "Active NXDN channels"});
const url = process.env.APP_URL || "http://127.0.0.1:5176";

try {
  await page.addInitScript(() => {
    const Native = window.AudioContext;
    window.AudioContext = class extends Native {
      createGain() {
        const gain = super.createGain();
        const tap = this.createAnalyser();
        gain.connect(tap);
        tap.fftSize = 4096;
        tap.smoothingTimeConstant = 0;
        window.hasTone = (hz) => {
          const bins = new Float32Array(tap.frequencyBinCount);
          tap.getFloatFrequencyData(bins);
          return bins[Math.round((hz * tap.fftSize) / this.sampleRate)] > -75;
        };
        return gain;
      }
    };
    const Worker = window.Worker;
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", ({data}) => {
          for (const event of data.events ?? []) {
            if (event.protocol === "nxdn") {
              window.lastBatch = event.batch;
            }
            if (event.nxdn) {
              window.audioFrames =
                (window.audioFrames ?? 0) + event.samples.length / 2;
            }
          }
        });
      }
    };
  });
  await page.goto(url);
  await page.getByLabel("Decoder", {exact: true}).selectOption("nxdn");
  await button("Try NXDN test signal").click();
  await button("Play audio").click();
  for (const hz of [1000, 1500]) {
    await expect
      .poll(() => page.evaluate((f) => window.hasTone?.(f), hz), {
        timeout: 10000,
        intervals: [100]
      })
      .toBe(true);
  }
  await expect(now).toContainText("438.50000 MHz");
  await expect(recent).toContainText("Privacy indicated", {timeout: 10000});
  await expect(recent).toContainText("Unencrypted");
  await recent.getByLabel("Edit alias for radio 1001").first().click();
  await page.getByLabel("Radio alias", {exact: true}).fill("Test unit");
  await button("Save alias").click();
  await expect(recent).toContainText("Test unit");
  await panel.getByText(/^Talkgroups & listening/).click();
  await panel.getByLabel("Alias for talkgroup 42").fill("Dispatch");
  await panel.getByLabel("Listen to talkgroup 42").uncheck();
  await expect(recent).toContainText("Dispatch");
  await panel.getByLabel("Listen to talkgroup 42").check();
  await panel.getByText(/^Talkgroups & listening/).click();
  const plan = panel.locator("summary").filter({hasText: "Channel plan & RAN"});
  await plan.press("Enter");
  await expect(panel.getByLabel("RAN filter")).toBeVisible();
  await panel.screenshot({path: dir + "/desktop.png"});
  for (const width of [581, 580, 360]) {
    await page.setViewportSize({width, height: 840});
    await expect(panel).toBeVisible();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1
      ),
      "Page overflow at " + width
    );
    if (width === 360) {
      await panel.screenshot({path: dir + "/phone.png"});
      await plan.tap();
      await expect(panel.getByLabel("RAN filter")).toBeHidden();
    }
  }
  await button("Stop test signal").click();
  await page.setViewportSize({width: 1440, height: 1120});
  const tuning = page.getByLabel("Decoder frequency", {exact: true});
  await tuning.fill("438.50625");
  await button("Tune decoder").click();
  await plan.click();
  await panel
    .getByLabel("Additional frequencies (MHz)")
    .fill("438.51875, 438.53125");
  await panel.getByLabel("RAN filter").fill("6");
  await button("Apply channel plan").click();
  await expect(now.locator("tbody tr")).toHaveCount(3);
  await expect(now).toContainText("438.50625 MHz");
  await expect(now).toContainText("438.53125 MHz");
  console.log(
    "NXDN48 browser audio, call history, aliases, controls and responsive checks passed."
  );

  // Optional local replay. Neither samples nor identifying fields go into the test output.
  const path = process.env.NXDN_CAPTURE;
  if (path) {
    await page.reload();
    await page.getByLabel("Decoder", {exact: true}).selectOption("nxdn");
    await plan.click();
    await expect(panel.getByLabel("RAN filter")).toHaveValue("6");
    await panel.locator("summary").filter({hasText: "Replay NXDN IQ"}).click();
    await panel.getByLabel("NXDN IQ recording").setInputFiles(path);
    await panel
      .getByLabel("NXDN replay metadata")
      .setInputFiles(path.replace(/\.cu8$/i, ".sigmf-meta"));
    await panel.getByLabel("Process as fast as possible").uncheck();
    await button("Replay NXDN IQ").click();
    await button("Play audio").click();
    await expect(panel).toContainText("Replay complete", {timeout: 90000});
    const stats = await page.evaluate(() => {
      const {channels, calls, frames, voice, facch, failed} = window.lastBatch;
      return {
        channels: channels.length,
        calls: calls.length,
        frames,
        facch,
        failed,
        voice,
        audioFrames: window.audioFrames,
        concealed: calls.reduce((n, c) => n + c.concealed, 0)
      };
    });
    console.log("Local replay", stats);
    await expect(recent.locator("tbody tr")).toHaveCount(stats.calls);
    assert(stats.voice > 0 && stats.audioFrames === stats.voice * 960);
    await expect(tuning).toHaveValue("438.50625");
    await expect(panel.getByLabel("RAN filter")).toHaveValue("6");
    await panel.getByLabel("Process as fast as possible").check();
    await page.evaluate(() => {
      window.lastBatch = null;
      window.audioFrames = 0;
    });
    await button("Replay NXDN IQ").click();
    await expect
      .poll(() => page.evaluate(() => window.lastBatch?.fast))
      .toBe(true);
    await expect(panel).toContainText("Replay complete", {timeout: 90000});
    assert.deepEqual(
      await page.evaluate(() => [
        window.lastBatch.frames,
        window.lastBatch.voice,
        window.audioFrames
      ]),
      [stats.frames, stats.voice, 0]
    );
    console.log("Fast replay matched real-time results and left audio off.");
  }
  assert.deepEqual(errors, []);
} catch (e) {
  console.error(errors, await page.getByRole("alert").allTextContents());
  throw e;
} finally {
  await browser.close();
}

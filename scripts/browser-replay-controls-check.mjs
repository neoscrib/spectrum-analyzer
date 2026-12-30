import assert from "node:assert/strict";
import {mkdir, writeFile} from "node:fs/promises";
import {chromium, expect} from "@playwright/test";

await mkdir("artifacts/replay", {recursive: true});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true
});
try {
  const page = await browser.newPage({
    viewport: {width: 1440, height: 1100},
    serviceWorkers: "block"
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.__replayInputs = [];
    window.__replayPeak = null;
    const Native = window.Worker;
    window.Worker = class extends Native {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", ({data}) => {
          if (!data.spectrum?.length) {
            return;
          }
          let peak = 0;
          for (let i = 1; i < data.spectrum.length; i++) {
            if (data.spectrum.at(i) > data.spectrum.at(peak)) {
              peak = i;
            }
          }
          window.__replayPeak = {
            bin: peak,
            rate: data.sampleRate,
            samples: data.samples
          };
        });
      }
      postMessage(message, ...args) {
        if (message.type === "init" && message.input?.replay) {
          window.__replayInputs.push(message.input);
        }
        super.postMessage(message, ...args);
      }
    };
  });
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  await page.getByLabel("Decoder", {exact: true}).selectOption("none");
  const sampleRate = 4000000;
  const count = 131072;
  const center = 1575420000;
  const iq = new Float32Array(count * 2);
  for (let n = 0; n < count; n++) {
    const phase = (2 * Math.PI * 250000 * n) / sampleRate;
    iq[n * 2] = 0.25 * Math.cos(phase);
    iq[n * 2 + 1] = 0.25 * Math.sin(phase);
  }
  const name =
    "long-recording-name-for-responsive-file-selection-".repeat(3) +
    ".sigmf-data";
  const meta = {
    global: {
      "core:datatype": "cf32_le",
      "core:sample_rate": sampleRate,
      "custom:provenance": {source: "generated UI regression"}
    },
    captures: [
      {
        "core:sample_start": 0,
        "core:frequency": center,
        "core:datetime": "2022-03-27T11:32:04.2147593125Z"
      }
    ]
  };
  await page.getByLabel("Spectrum IQ recording", {exact: true}).setInputFiles({
    name,
    mimeType: "application/octet-stream",
    buffer: Buffer.from(iq.buffer)
  });
  await page
    .getByLabel("Spectrum replay metadata", {exact: true})
    .setInputFiles({
      name: "capture.sigmf-meta",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(meta))
    });
  await page.getByLabel("Process as fast as possible", {exact: true}).check();
  await page
    .getByRole("button", {name: "Replay spectrum IQ", exact: true})
    .click();
  await expect(
    page.getByRole("status").filter({hasText: "Replay complete"})
  ).toBeVisible();
  const evidence = await page.evaluate(() => ({
    input: window.__replayInputs[0],
    peak: window.__replayPeak
  }));
  assert.equal(evidence.input.format, "cf32");
  assert.equal(evidence.input.sampleRate, sampleRate);
  assert.deepEqual(evidence.input.metadata, meta);
  assert.equal(evidence.input.referenceTime, meta.captures[0]["core:datetime"]);
  assert.equal(evidence.peak.rate, sampleRate);
  assert(
    Math.abs(evidence.peak.bin - (4096 + 512)) <= 1,
    JSON.stringify(evidence.peak)
  );
  await page.getByLabel("Decoder", {exact: true}).selectOption("gps");
  const gps = page.getByLabel("GPS reception", {exact: true});
  await gps.locator(".gps-replay summary").click();
  await expect(gps.getByTestId("replay-selected-files")).toContainText(name);
  await expect(
    gps.getByRole("button", {name: "Replay GPS IQ", exact: true})
  ).toBeEnabled();
  await gps.getByRole("button", {name: "Replay GPS IQ", exact: true}).click();
  await expect(gps.locator(".gps-replay")).toContainText("Replay complete");
  const reused = await page.evaluate(() => window.__replayInputs.at(-1));
  assert.equal(reused.format, "cf32");
  assert.deepEqual(reused.metadata, meta);
  await expect(gps.getByTestId("gps-fix-status")).toHaveText("No position fix");
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({width, height: 1100});
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      ),
      `Replay overflow at ${width}`
    );
    await gps
      .locator(".gps-replay")
      .screenshot({path: `artifacts/replay/controls-${width}.png`});
  }
  await gps
    .getByRole("button", {name: "Clear selected files", exact: true})
    .click();
  await page.getByLabel("Decoder", {exact: true}).selectOption("ais");
  await page.locator(".ais-replay summary").click();
  await expect(
    page.getByRole("button", {name: "Replay AIS IQ", exact: true})
  ).toBeDisabled();
  await expect(page.getByTestId("replay-selected-files")).toHaveCount(0);
  assert.deepEqual(errors, []);
  await writeFile(
    "artifacts/replay/controls.json",
    JSON.stringify({evidence, reused, errors}, null, 2)
  );
  console.log(
    "Shared IQ replay: CF32 frequency scale, provenance, decoder reuse, clear and responsive layout passed"
  );
} finally {
  await browser.close();
}

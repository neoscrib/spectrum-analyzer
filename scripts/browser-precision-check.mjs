import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile, mkdir, writeFile} from "node:fs/promises";
import {chromium, expect} from "@playwright/test";

await mkdir("artifacts/precision", {recursive: true});
const app = process.env.APP_URL || "http://127.0.0.1:5176";
const bridge = spawn(
  process.env.PYTHON || "python3",
  [
    "bridge/sdr_bridge.py",
    "--port",
    "0",
    "--test-signal",
    "--origin",
    new URL(app).origin
  ],
  {stdio: ["ignore", "pipe", "inherit"]}
);
let browser;
const results = [];
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          Error(
            "Generated bridge did not start; install bridge/requirements.txt and set PYTHON"
          )
        ),
      15000
    );
    let output = "";
    bridge.stdout.on("data", (chunk) => {
      output += chunk;
      const url = output.match(/ws:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (url) {
        clearTimeout(timer);
        resolve(url);
      }
    });
    bridge.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    bridge.once("exit", (code) => {
      clearTimeout(timer);
      reject(Error(`Generated bridge stopped (${code})`));
    });
  });
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
    headless: true
  });
  for (const format of ["cs16", "cf32"]) {
    const context = await browser.newContext({
      serviceWorkers: "block",
      viewport: {width: 1440, height: 1100}
    });
    await context.addInitScript(() => {
      localStorage.setItem("spectrum-show-rf-plots", "false");
      localStorage.setItem(
        "spectrum-settings",
        JSON.stringify({
          decoder: "nfm",
          center: 462400000,
          channel: 462425000,
          bandwidth: 12500,
          gain: 24,
          ppm: 0
        })
      );
      window.__precision = {
        input: null,
        firstRecord: null,
        gps: null,
        samples: 0
      };
      const Native = window.Worker;
      window.Worker = class extends Native {
        constructor(...args) {
          super(...args);
          this.addEventListener("message", ({data}) => {
            if (data.type !== "processed") {
              return;
            }
            window.__precision.samples += data.samples;
            if (data.recording && !window.__precision.firstRecord) {
              window.__precision.firstRecord = [
                ...new Uint8Array(data.recording.data).slice(0, 32)
              ];
            }
            for (const event of data.events) {
              if (event.type === "telemetry" && event.protocol === "gps") {
                window.__precision.gps = event.batch;
              }
            }
          });
        }
        postMessage(message, ...args) {
          if (message.type === "init") {
            window.__precision.input = message.input;
          }
          super.postMessage(message, ...args);
        }
      };
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(app);
    await page.getByLabel("Radio source", {exact: true}).selectOption("soapy");
    await page.getByLabel("SDR bridge URL", {exact: true}).fill(url);
    await page
      .getByLabel("Bridge IQ sample format", {exact: true})
      .selectOption(format);
    await expect(page.getByLabel("Decoder", {exact: true})).toHaveValue("none");
    await page
      .getByRole("button", {name: "Connect SDR bridge", exact: true})
      .click();
    await expect
      .poll(() => page.evaluate(() => window.__precision.samples), {
        timeout: 15000
      })
      .toBeGreaterThan(2400000);
    await expect(page.getByTestId("receiver-format")).toContainText(
      `→ ${format.toUpperCase()}`
    );
    await expect(
      page.getByLabel("Decoder", {exact: true}).locator('option[value="wfm"]')
    ).toBeDisabled();
    const input = await page.evaluate(() => window.__precision.input);
    assert.equal(input.format, format);
    await page.getByLabel("Recording format").selectOption("iq");
    await page
      .getByLabel("Save destination", {exact: true})
      .selectOption("download");
    await page
      .getByLabel("Recording duration", {exact: true})
      .selectOption("2");
    await page.getByRole("button", {name: "Record IQ", exact: true}).click();
    await expect(page.getByTestId("iq-recording-status")).toHaveText(
      "Ready to download",
      {timeout: 15000}
    );
    async function download(name, path) {
      const ready = page.waitForEvent("download");
      await page.getByRole("button", {name, exact: true}).click();
      const downloaded = await ready;
      await downloaded.saveAs(path);
      return downloaded.suggestedFilename();
    }
    const dataPath = `artifacts/precision/capture.${format}`;
    const filename = await download(`Download IQ (.${format})`, dataPath);
    assert(filename.endsWith(`.${format}`));
    await download(
      "Download SigMF metadata",
      `artifacts/precision/${format}.sigmf-meta`
    );
    const meta = JSON.parse(
      await readFile(`artifacts/precision/${format}.sigmf-meta`, "utf8")
    );
    const raw = await readFile(dataPath);
    const stride = format === "cs16" ? 4 : 8;
    assert.equal(raw.length, 2 * 2400000 * stride);
    assert.equal(meta.annotations[0]["core:sample_count"], 4800000);
    assert.equal(
      meta.global["core:datatype"],
      format === "cs16" ? "ci16_le" : "cf32_le"
    );
    assert.equal(meta.global["core:dataset"], filename);
    assert.equal(meta.global["spectrum:receiver"].generated, true);
    assert.match(meta.global["core:description"], /GENERATED/);
    assert(!meta.global["core:description"].includes("8-bit quantization"));
    assert.deepEqual(
      [...raw.subarray(0, 32)],
      await page.evaluate(() => window.__precision.firstRecord)
    );
    await page.getByLabel("Decoder", {exact: true}).selectOption("gps");
    await expect
      .poll(
        () =>
          page.evaluate(
            () => window.__precision.gps?.acquisition.searched ?? 0
          ),
        {timeout: 20000}
      )
      .toBeGreaterThan(0);
    const gps = await page.evaluate(() => window.__precision.gps);
    assert.equal(gps.input.format, format);
    assert.equal(gps.source, "test");
    assert.equal(gps.fix, null, "Generated NFM cannot supply a GPS position");
    await expect(page.getByLabel("GPS reception", {exact: true})).toContainText(
      "not received satellite RF"
    );
    await page
      .getByRole("button", {name: "Stop receiver", exact: true})
      .click();
    for (const width of [768, 390]) {
      await page.setViewportSize({width, height: 1100});
      await expect(page.locator(".page-heading")).toHaveCount(0);
      await expect(
        page.getByRole("button", {name: "Receiver", exact: true})
      ).toBeVisible();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        ),
        `Precision overflow at ${width}`
      );
    }
    await page.screenshot({
      path: `artifacts/precision/${format}-mobile.png`,
      fullPage: true
    });
    await expect(page.getByRole("alert")).not.toBeVisible();
    assert.deepEqual(errors, []);
    results.push({
      format,
      bytes: raw.length,
      metadata: meta,
      gpsInput: gps.input,
      errors
    });
    await context.close();
  }
  await writeFile(
    "artifacts/precision/results.json",
    JSON.stringify(results, null, 2)
  );
  console.log(
    "SoapySDR precision: negotiated CS16/CF32, unchanged worker-to-file bytes, exact duration/metadata, GPS input, honest generated labeling and mobile passed"
  );
  // Retain the existing CU8 NFM/audio, retuning, recording and direct HackRF
  // regression against the same owned generated bridge; no shared server needed.
  const regression = spawn(
    process.execPath,
    ["scripts/browser-sources-check.mjs"],
    {
      env: {...process.env, APP_URL: app, BRIDGE_URL: url},
      stdio: "inherit"
    }
  );
  await new Promise((resolve, reject) => {
    regression.once("error", reject);
    regression.once("exit", (code) =>
      code === 0
        ? resolve()
        : reject(Error(`CU8 source regression failed (${code})`))
    );
  });
} finally {
  await browser?.close();
  bridge.kill("SIGINT");
}

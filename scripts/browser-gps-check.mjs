import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

await mkdir("artifacts/gps", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 1120 },
  serviceWorkers: "block",
});
const tiles = [];
// Keep fixture positions and automated tile requests local.
await page.route("https://tile.openstreetmap.org/**", (r) => {
  tiles.push(r.request().url());
  return r.fulfill({
    contentType: "image/png",
    body: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  });
});
const errors = [],
  fetched = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("request", (r) => {
  if (/\.wasm(?:\?|$)/.test(r.url())) fetched.push(r.url());
});
await page.addInitScript(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: {
      async writeText(text) {
        window.copiedPair = text;
      },
    },
  });
  navigator.geolocation.getCurrentPosition = () => {
    throw Error("GPS must use RF, not geolocation");
  };
  navigator.geolocation.watchPosition = () => {
    throw Error("GPS must use RF, not geolocation");
  };
});
const panel = page.getByLabel("GPS reception", { exact: true });
async function download(name) {
  const ready = page.waitForEvent("download");
  await panel
    .getByRole("button", {
      name: "Export GPS observations & navigation",
      exact: true,
    })
    .click();
  const path = `artifacts/gps/browser-${name}.json`;
  await (await ready).saveAs(path);
  return JSON.parse(await readFile(path, "utf8"));
}
async function replay(path, metadata) {
  await panel.locator(".gps-replay summary").click();
  await panel
    .getByLabel("GPS IQ recording", { exact: true })
    .setInputFiles(path);
  await panel
    .getByLabel("GPS replay metadata", { exact: true })
    .setInputFiles(metadata);
  await panel.getByLabel("Process as fast as possible").check();
  await panel
    .getByRole("button", { name: "Replay GPS IQ", exact: true })
    .click();
  // Wait for the new run before matching a previous file’s completion.
  await expect(panel.locator(".gps-replay")).toContainText("Replaying", {
    timeout: 15000,
  });
  await expect(panel.locator(".gps-replay")).toContainText("Replay complete", {
    timeout: 120000,
  });
}
try {
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  await page.getByLabel("Decoder", { exact: true }).selectOption("gps");
  await expect(panel).toBeVisible();
  assert.equal(fetched.length, 0, "Idle decoder selection must not load WASM");
  await panel.getByLabel("GPS PRNs", { exact: true }).fill("1");
  await panel
    .getByRole("button", { name: "Save GPS settings", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Try GPS acquisition test", exact: true })
    .click();
  await expect(
    panel.getByTestId("gps-satellites").locator('[data-prn="1"]'),
  ).toContainText("tracking", { timeout: 15000 });
  await expect(panel).toContainText("GENERATED RF TEST");
  await expect(panel.getByTestId("gps-fix-status")).toHaveText(
    "No position fix",
  );
  const copy = panel.getByRole("button", { name: "Copy coordinates" });
  const show = panel.getByRole("button", { name: "Show map" });
  await expect(copy).toBeDisabled();
  await expect(show).toBeDisabled();
  await panel.locator(".gps-loss summary").click();
  await expect(panel.getByLabel("Loss window")).toHaveValue("250");
  await panel.getByLabel("Loss window").selectOption("500");
  await expect(
    panel.getByRole("button", { name: "Export latest loss JSON" }),
  ).toBeDisabled();
  await panel.locator(".gps-diagnostics summary").first().click();
  await expect(panel.getByTestId("gps-correlation")).toBeVisible();
  await page
    .getByRole("button", { name: "Stop test signal", exact: true })
    .click();
  const rollingReady = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Export rolling log" }).click();
  const rolling = JSON.parse(
    await readFile(await (await rollingReady).path(), "utf8"),
  );
  assert(rolling.blocks.some((b) => b.trace.promptPower.length));
  assert(
    rolling.blocks.some((b) => b.trace.observations.some((o) => o.confirmed)),
  );
  assert.equal(rolling.configuration.source, "test");
  assert.equal(rolling.event, undefined);
  const generated = await download("generated");
  assert.equal(generated.source, "test");
  assert.equal(generated.fix, null);
  assert.equal(generated.runtime.engine, "simd");
  assert.equal(generated.runtime.acquisitionMode, "worker");
  assert(
    rolling.blocks.some((b) => b.acquisitionWorker && b.acquisitionMs > 0),
  );
  await expect(panel.getByTestId("gps-runtime")).toContainText(
    "SIMD-accelerated FFT",
  );
  assert.equal(generated.subframes.length, 0);
  assert(generated.channels.some((c) => c.prn === 1 && c.state === "tracking"));
  assert(Math.abs(generated.channels[0].dopplerHz - 1250) < 50);
  assert(
    fetched.every((url) => /gps(?:_simd)?_bg/.test(url)),
    `Unexpected decoder load: ${fetched}`,
  );
  assert.equal(
    fetched.length,
    1,
    "GPS test source and receiver must share one WASM engine",
  );
  await panel.screenshot({ path: "artifacts/gps/browser-generated.png" });
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 1120 });
    await expect(panel.getByTestId("gps-correlation")).toBeVisible();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `GPS overflow at ${width}`,
    );
    await panel.screenshot({ path: `artifacts/gps/browser-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 1120 });
  if (process.env.GPS_LOSS_CAPTURE) {
    // Optional private CU8 fixture containing at least one group loss with
    // enough history and post-roll. No position or raw IQ in this export.
    await panel.getByLabel("GPS PRNs", { exact: true }).fill("all");
    await panel
      .getByRole("button", { name: "Save GPS settings", exact: true })
      .click();
    await panel.locator(".gps-replay summary").click();
    const file = process.env.GPS_LOSS_CAPTURE;
    await panel
      .getByLabel("GPS IQ recording", { exact: true })
      .setInputFiles(file);
    await panel
      .getByLabel("GPS replay metadata", { exact: true })
      .setInputFiles(file.replace(/\.cu8$/, ".sigmf-meta"));
    await panel.getByLabel("Process as fast as possible").check();
    await panel
      .getByRole("button", { name: "Replay GPS IQ", exact: true })
      .click();
    await expect(panel.locator(".gps-replay")).toContainText(
      "Replay complete",
      { timeout: 360000 },
    );
    const ready = page.waitForEvent("download");
    await panel
      .getByRole("button", { name: "Export latest loss JSON" })
      .click();
    const report = JSON.parse(
      await readFile(await (await ready).path(), "utf8"),
    );
    assert.equal(report.configuration.source, "replay");
    assert(
      report.event.complete &&
        report.event.preSeconds >= 10 &&
        report.event.postSeconds >= 5,
    );
    assert(report.event.losses.length >= 2);
    assert(
      report.event.losses.every(
        (l) => l.firstAbnormal.sample < l.declaration.sample,
      ),
    );
    assert(report.blocks.every((b) => b.transfer === undefined));
    console.log(
      "Replayed group losses",
      report.counters.triggers,
      "Latest clock excess (ms)",
      report.event.clockExcessMs,
    );
    await panel.locator(".gps-replay summary").click();
  }
  if (process.env.GPS_CAPTURE || process.env.GPS_SIM_CAPTURE) {
    await panel.getByLabel("GPS PRNs", { exact: true }).fill("all");
    await panel.locator(".gps-advanced summary").click();
    await panel
      .getByLabel("GPS processing budget", { exact: true })
      .selectOption("16");
    await panel
      .getByLabel("GPS maximum channels", { exact: true })
      .selectOption("12");
    await panel
      .getByRole("button", { name: "Save GPS settings", exact: true })
      .click();
  }
  if (process.env.GPS_CAPTURE) {
    await replay(
      process.env.GPS_CAPTURE,
      process.env.GPS_CAPTURE.replace(/\.sigmf-data$/, ".sigmf-meta"),
    );
    const real = await download("zenodo");
    assert.equal(real.source, "replay");
    assert.equal(real.runtime.acquisitionMode, "replay");
    assert.equal(real.sampleRate, 4000000);
    assert.equal(real.referenceTime, "2022-03-27T11:32:04.2147593125Z");
    for (const prn of [2, 11, 12, 22, 25, 31, 32])
      assert(
        real.channels.some((c) => c.prn === prn),
        `Missing real PRN ${prn}`,
      );
    assert(real.subframes.length >= 7);
    assert.equal(real.fix, null);
    await panel.locator(".gps-diagnostics summary").nth(1).click();
    await expect(panel.locator(".gps-diagnostics").nth(1)).toContainText(
      "All 10 word parities passed",
    );
    await panel.screenshot({ path: "artifacts/gps/browser-zenodo.png" });
    // Keep file controls visible for the next replay.
    await panel.locator(".gps-replay summary").click();
  }
  if (process.env.GPS_SIM_CAPTURE) {
    const metadata = "artifacts/gps/generated-position.sigmf-meta";
    await writeFile(
      metadata,
      JSON.stringify({
        global: {
          "core:datatype": "ci16_le",
          "core:sample_rate": 2400000,
          "core:description":
            "Independent GPS-SDR-SIM RF fixture; not live reception",
        },
        captures: [
          {
            "core:frequency": 1575420000,
            "core:sample_start": 0,
            "core:datetime": "2022-01-01T00:00:00Z",
          },
        ],
      }),
    );
    await replay(process.env.GPS_SIM_CAPTURE, metadata);
    const simulated = await download("position");
    assert(simulated.fix, simulated.reason);
    assert(Math.abs(simulated.fix.latitude - 45) < 0.001);
    assert(Math.abs(simulated.fix.longitude + 93) < 0.001);
    assert(Math.abs(simulated.fix.altitudeM - 300) < 200);
    await expect(panel.getByTestId("gps-fix-status")).toHaveText(
      "Last SDR position fix",
    );
    await expect(panel.getByRole("img", { name: /Sky plot/ })).toBeVisible();
    assert.deepEqual(tiles, []);
    const pair = `${simulated.fix.latitude.toFixed(6)}, ${simulated.fix.longitude.toFixed(6)}`;
    await copy.click();
    await expect(panel.getByRole("button", { name: "Copied" })).toBeVisible();
    assert.equal(await page.evaluate(() => window.copiedPair), pair);
    await show.click();
    const map = panel.getByRole("region", { name: "Replay GPS position map" });
    const pin = map.locator(".gps-map-pin");
    await expect(pin).toBeVisible();
    const disc = map.locator(".gps-map-uncertainty");
    await expect(disc).toBeVisible();
    await expect(panel.locator(".gps-position-actions")).toContainText(
      `Shaded radius ${simulated.fix.horizontalSigmaM.toFixed(1)} m`,
    );
    const diameter = () =>
      disc.evaluate((el) => el.getBoundingClientRect().width);
    const metersPerPixel =
      (2 *
        Math.PI *
        6371000 *
        Math.cos((simulated.fix.latitude * Math.PI) / 180)) /
      (256 * 2 ** 18);
    const expected = (2 * simulated.fix.horizontalSigmaM) / metersPerPixel;
    await expect.poll(diameter).toBeCloseTo(expected, 1);
    await expect(map.getByText("OpenStreetMap", { exact: true })).toBeVisible();
    // Web Mercator tile containing the independent fixture at 45° N, 93° W.
    await expect
      .poll(() => tiles)
      .toContain("https://tile.openstreetmap.org/18/63351/94299.png");
    const centered = () =>
      pin.evaluate((el) => {
        const m = el.closest(".leaflet-container").getBoundingClientRect();
        const p = el.getBoundingClientRect();
        return (
          Math.hypot(
            p.x + p.width / 2 - m.x - m.width / 2,
            p.y + p.height / 2 - m.y - m.height / 2,
          ) < 3
        );
      });
    await expect.poll(centered).toBe(true);
    await map.getByRole("button", { name: "Zoom in" }).click();
    await expect.poll(diameter).toBeCloseTo(expected * 2, 1);
    await map.getByRole("button", { name: "Zoom out" }).click();
    await expect.poll(diameter).toBeCloseTo(expected, 1);
    await map.scrollIntoViewIfNeeded();
    const rect = await map.boundingBox();
    await page.mouse.move(rect.x + 100, rect.y + 100);
    await page.mouse.down();
    await page.mouse.move(rect.x + 200, rect.y + 150, { steps: 12 });
    await page.mouse.up();
    await expect.poll(centered).toBe(false);
    await panel.getByRole("button", { name: "Recenter" }).click();
    await expect.poll(centered).toBe(true);
    await panel.screenshot({ path: "artifacts/gps/browser-position.png" });
    for (const width of [768, 390]) {
      await page.setViewportSize({ width, height: 1120 });
      await expect.poll(centered).toBe(true);
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await panel
        .locator(".gps-position-actions")
        .screenshot({ path: `artifacts/gps/browser-map-${width}.png` });
    }
    await panel.getByRole("button", { name: "Hide map" }).click();
    await expect(map).toHaveCount(0);
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(Error("denied"));
    });
    await copy.click();
    await expect(panel.getByLabel("Coordinates to copy")).toHaveValue(pair);
    assert.equal(simulated.runtime.restoredEphemerides, undefined);
  }
  assert.deepEqual(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("spectrum-gps-ephemeris-"),
      ),
    ),
    [],
  );
  if (!process.env.GPS_SIM_CAPTURE) {
    assert.deepEqual(tiles, []);
  }
  assert.deepEqual(errors, []);
  console.log(
    "GPS browser: RF acquisition/tracking, honest no-fix, lazy loading, export, mobile, replay and optional RF position passed",
  );
} finally {
  await browser.close();
}

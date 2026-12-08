import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
await mkdir("artifacts/ais", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
});
const context = await browser.newContext({
  serviceWorkers: "block",
  viewport: { width: 1440, height: 1120 },
});
await context.route("https://tile.openstreetmap.org/**", (route) =>
  route.abort(),
);
await context.addInitScript(() =>
  localStorage.setItem("spectrum-show-rf-plots", "false"),
);
const page = await context.newPage(),
  errors = [],
  wasm = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("request", (r) => {
  if (/\.wasm(?:\?|$)/.test(r.url())) wasm.push(r.url());
});
const panel = page.getByLabel("AIS reception", { exact: true });
async function download(button, name) {
  const next = page.waitForEvent("download");
  await panel.getByRole("button", { name: button, exact: true }).click();
  const path = `artifacts/ais/browser-${name}`;
  await (await next).saveAs(path);
  return readFile(path, "utf8");
}
try {
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  await page.getByLabel("Decoder", { exact: true }).selectOption("ais");
  await expect(panel).toBeVisible();
  assert.equal(wasm.length, 0);
  await expect(
    page.getByLabel("CENTER FREQUENCY", { exact: true }),
  ).toHaveValue("162.0000");
  await page
    .getByRole("button", { name: "Try AIS test signal", exact: true })
    .click();
  await expect(panel.getByTestId("ais-vessels")).toContainText(
    "SPECTRUM TEST SHIP",
    { timeout: 15000 },
  );
  await expect(panel.getByTestId("ais-vessels")).toContainText(
    "SPECTRUM CLASS B",
  );
  await expect(panel.locator(".leaflet-marker-icon")).toHaveCount(5);
  await expect(panel).toContainText("GENERATED RF TEST");
  await expect(
    page.getByRole("button", { name: "Play audio", exact: true }),
  ).toBeDisabled();
  await panel
    .getByRole("button", { name: "Fit visible vessels", exact: true })
    .click();
  await panel.getByRole("button", { name: "367001001", exact: true }).click();
  await expect(panel).toContainText("WDC1234");
  await panel.getByLabel("Follow selected vessel", { exact: true }).check();
  await panel.getByLabel("Filter AIS vessels", { exact: true }).fill("DULUTH");
  await expect(
    panel.getByTestId("ais-vessels").locator("tbody tr"),
  ).toHaveCount(1);
  await expect(panel.locator(".leaflet-marker-icon")).toHaveCount(1);
  await panel.getByLabel("Filter AIS vessels", { exact: true }).fill("");
  await panel
    .getByLabel("AIS entity filter", { exact: true })
    .selectOption("aid");
  await expect(panel.getByTestId("ais-vessels")).toContainText(
    "Navigation aid",
  );
  await expect(panel.locator(".leaflet-marker-icon")).toHaveCount(1);
  await panel
    .getByLabel("AIS entity filter", { exact: true })
    .selectOption("all");
  await panel.getByLabel("OpenStreetMap tiles", { exact: true }).uncheck();
  await context.setOffline(true);
  await expect(panel.getByTestId("ais-summary")).toContainText("6 / 5");
  await page
    .getByRole("button", { name: "Stop test signal", exact: true })
    .click();
  await expect.poll(() => page.workers().length).toBe(0);
  const generated = JSON.parse(
    await download("Export AIS JSON", "generated.json"),
  );
  assert.equal(generated.source, "test");
  assert.equal(generated.vessels.length, 6);
  assert(
    generated.vessels.some(
      (v) => v.mmsi === "367001002" && v.fields.callsign.value === "WXY9876",
    ),
  );
  assert(
    wasm.every((url) => /\/ais[^/]*\.wasm/.test(url)),
    wasm.join("\n"),
  );
  await download("Export AIS NMEA", "generated.nmea");
  await panel.getByText(/^Raw messages ·/).click();
  await panel
    .getByTestId("ais-messages")
    .getByText("5 · Static & voyage", { exact: true })
    .first()
    .click();
  await expect(panel.getByTestId("ais-message-inspector")).toContainText(
    "DULUTH",
  );
  await expect(panel.getByTestId("ais-message-inspector")).toContainText(
    "!AIVDM,2,1",
  );
  await panel.screenshot({ path: "artifacts/ais/browser-generated.png" });
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 1120 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `AIS overflow ${width}`,
    );
    await panel.screenshot({ path: `artifacts/ais/browser-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 1120 });
  await context.setOffline(false);
  await panel.locator(".ais-replay summary").click();
  await panel
    .getByLabel("AIS IQ recording", { exact: true })
    .setInputFiles("artifacts/ais/generated.cu8");
  await panel
    .getByLabel("AIS replay metadata", { exact: true })
    .setInputFiles("artifacts/ais/generated.sigmf-meta");
  await panel
    .getByLabel("Process as fast as possible", { exact: true })
    .check();
  await panel
    .getByRole("button", { name: "Replay AIS IQ", exact: true })
    .click();
  await expect(panel.locator(".ais-replay")).toContainText("Replay complete", {
    timeout: 20000,
  });
  const replay = JSON.parse(await download("Export AIS JSON", "replay.json"));
  assert.equal(replay.source, "replay");
  assert.equal(
    replay.stats.channels.reduce((s, c) => s + c.valid, 0),
    12,
  );
  assert.equal(replay.referenceTime, "2026-12-07T12:00:00Z");
  if (process.env.AIS_CAPTURE) {
    await panel
      .getByLabel("AIS IQ recording", { exact: true })
      .setInputFiles(process.env.AIS_CAPTURE);
    await panel
      .getByLabel("AIS replay metadata", { exact: true })
      .setInputFiles(process.env.AIS_CAPTURE.replace(/\.cs16$/, ".sigmf-meta"));
    const start = performance.now();
    await panel
      .getByRole("button", { name: "Replay AIS IQ", exact: true })
      .click();
    await expect(panel.locator(".ais-replay")).toContainText(
      "Replay complete · 60.000 s",
      { timeout: 60000 },
    );
    const real = JSON.parse(await download("Export AIS JSON", "real.json"));
    assert.equal(real.source, "replay");
    assert.equal(real.input.sampleRate, 250000);
    assert.equal(real.stats.discontinuities, 0);
    assert.equal(real.stats.dropped, 0);
    assert(real.stats.channels.every((c) => c.valid >= 300));
    assert(real.stats.positioned > 20);
    await panel
      .getByRole("button", { name: "Fit visible vessels", exact: true })
      .click();
    await panel.screenshot({ path: "artifacts/ais/browser-real.png" });
    console.log(
      "Real 60 s browser replay ms",
      Math.round(performance.now() - start),
      "frames",
      real.stats.channels.reduce((s, c) => s + c.valid, 0),
      "entities",
      real.vessels.length,
    );
  }
  // CPU-throttled streaming includes native DSP, worker transfer and UI, with
  // the ordinary RF plots disabled. It is a stress check, not a Pixel claim.
  await page.reload();
  await page
    .getByLabel("Capture sample rate", { exact: true })
    .selectOption("2400000");
  await page.getByLabel("Decoder", { exact: true }).selectOption("ais");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page
    .getByRole("button", { name: "Try AIS test signal", exact: true })
    .click();
  await expect
    .poll(async () => panel.getByTestId("ais-summary").textContent(), {
      timeout: 20000,
    })
    .toMatch(/8\.\d+ s|9\.\d+ s|1\d\.\d+ s/);
  await page
    .getByRole("button", { name: "Stop test signal", exact: true })
    .click();
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const throttled = JSON.parse(
    await download("Export AIS JSON", "throttled.json"),
  );
  assert.equal(throttled.stats.discontinuities, 0);
  assert.equal(throttled.stats.dropped, 0);
  assert(throttled.seconds >= 8);
  assert(throttled.stats.processingMs < throttled.seconds * 1000);
  await expect(page.getByRole("alert")).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log(
    "AIS browser: actual RF demo, map/list/detail links, offline, mobile, exports, replay, clean shutdown and 4× CPU stress passed",
  );
} finally {
  await browser.close();
}

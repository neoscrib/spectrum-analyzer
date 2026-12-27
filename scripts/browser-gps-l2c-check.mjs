// All RF stays local, including optional private recordings. Block external
// tiles and check numerical results without writing out user positions.
import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1024 },
    serviceWorkers: "block",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  const panel = page.getByLabel("GPS reception", { exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const signal = field("GPS signal");
  const status = page.getByTestId("gps-satellites");
  const exported = async () => {
    const got = page.waitForEvent("download");
    await click("Export GPS observations & navigation");
    return JSON.parse(await readFile(await (await got).path(), "utf8"));
  };
  await field("Decoder").selectOption("gps");
  await expect(signal).toHaveValue("l1");
  await expect(field("GPS maximum channels")).toHaveValue("16");
  await signal.selectOption("l2c");
  await expect(page.locator("#center")).toHaveValue("1227.6000");
  await expect(field("GPS Doppler step")).toHaveValue("25");
  await field("GPS PRNs").fill("1");
  await field("GPS Doppler range").fill("2000");
  await click("Save GPS settings");
  await click("Try GPS acquisition test");
  await expect(status).toContainText("tracking", { timeout: 18000 });
  await expect(status).toContainText("Locked ·", { timeout: 8000 });
  await expect(panel.getByTestId("gps-runtime")).toContainText(
    "Dedicated acquisition worker",
  );
  const test = await exported();
  assert.equal(test.signal, "l2c");
  assert.equal(test.fix, null);
  assert.equal(test.source, "test");
  assert.equal(test.observations[0].carrierHz, 1227600000);
  assert.equal(test.channels[0].state, "tracking");
  assert.equal(test.runtime.restoredEphemerides, undefined);
  // Retune a running stream. Reinitialization must also restart the fixture
  // and cannot attribute the previous band’s observations to the new one.
  await signal.selectOption("l1");
  await expect(page.locator("#center")).toHaveValue("1575.4200");
  await expect(status).not.toContainText("CL pilot");
  await expect(status).toContainText("tracking", { timeout: 18000 });
  const l1 = await exported();
  assert.equal(l1.signal, "l1");
  assert.equal(l1.observations[0].carrierHz, 1575420000);
  assert.notEqual(
    l1.observations[0].clockDomain,
    test.observations[0].clockDomain,
  );
  assert.equal(l1.channels[0].clEpoch, undefined);
  await signal.selectOption("l2c");
  await expect(status).toContainText("Locked ·", { timeout: 18000 });
  await click("Stop test signal");
  await mkdir("artifacts/gps", { recursive: true });
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await panel.screenshot({ path: `artifacts/gps/l2c-${width}.png` });
  }
  await signal.selectOption("l1");
  await expect(page.locator("#center")).toHaveValue("1575.4200");
  await expect(field("GPS PRNs")).toHaveValue("all");
  await expect(status.locator("tbody tr")).toHaveCount(0);
  await signal.selectOption("l2c");
  await expect(field("GPS PRNs")).toHaveValue("1");
  await expect(field("GPS Doppler range")).toHaveValue("2000");
  const path = process.env.GPS_L2_IQ;
  if (path) {
    await field("GPS PRNs").fill(process.env.GPS_L2_PRNS || "all");
    await field("GPS Doppler range").fill("5000");
    await click("Save GPS settings");
  }
  const replay = panel.locator(".gps-replay");
  await replay.locator("summary").click();
  await field("GPS IQ recording").setInputFiles(
    path || {
      name: "quiet.cu8",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(800000, 128),
    },
  );
  if (process.env.GPS_L2_META)
    await field("GPS replay metadata").setInputFiles(process.env.GPS_L2_META);
  await field("Process as fast as possible").check();
  await click("Replay GPS IQ");
  await expect(replay).toContainText("Replay complete", { timeout: 240000 });
  const result = await exported();
  assert.equal(result.source, "replay");
  assert.equal(result.signal, "l2c");
  if (path) {
    assert(
      result.subframes.some(
        (f) =>
          f.cnav.crcValid &&
          f.bits.length === 300 &&
          f.cnav.symbols.length === 600,
      ),
    );
    assert(
      result.fix?.satellites.length >= 4,
      "An L2-only reference fixture must produce a fix",
    );
    assert(
      result.observations.filter((o) => o.pseudorangeM != null).length >= 4,
    );
    assert(
      result.observations.every(
        (o) =>
          o.signal === "l2c" &&
          o.clockDomain !== test.observations[0].clockDomain,
      ),
    );
    console.log(
      "L2 replay",
      result.sample / result.sampleRate,
      "s",
      result.fix.satellites.length,
      "used",
      result.losses,
      "losses",
      result.fix.residualRmsM,
      "m RMS",
    );
  } else assert.equal(result.channels.length, 0);
  await signal.selectOption("l1");
  await expect(panel.getByTestId("gps-fix-status")).toContainText(
    "No position fix",
  );
  await expect(status.locator("tbody tr")).toHaveCount(0);
  assert.equal(result.runtime.restoredEphemerides, undefined);
  assert.deepEqual(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("spectrum-gps-ephemeris-"),
      ),
    ),
    [],
  );
  assert.deepEqual(errors, []);
  console.log(
    "GPS band switch, CM and CL, dedicated acquisition, mobile layout, exports and replay passed",
  );
} finally {
  await browser.close();
}

import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
const hardware = process.env.GPU_HARDWARE === "1";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: !hardware,
  args: process.env.GPU_FLAGS?.split(" ").filter(Boolean),
});
try {
  const page = await browser.newPage({
    serviceWorkers: "block",
    viewport: { width: 1440, height: 1050 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  if (!hardware)
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "gpu", { value: undefined }),
    );
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  const controls = page.locator(".acceleration-control");
  const mode = page.getByLabel("DSP acceleration");
  await mode.selectOption("cpu");
  await page.reload();
  await expect(mode).toHaveValue("cpu");
  await mode.selectOption("gpu");
  await page.getByRole("button", { name: "Try FM test signal" }).click();
  const plot = page.locator("canvas").first();
  const signal = () =>
    plot.evaluate((c) => {
      const ctx = c.getContext("2d");
      const pixels = (y, h) => ctx.getImageData(52, y, c.width - 68, h).data;
      return [
        pixels(30, Math.round(c.height * 0.49) - 30).filter(
          (x, i) => i % 4 === 1 && x > 180,
        ).length,
        pixels(Math.round(c.height * 0.49 + 44), 5).filter(
          (x, i) => i % 4 === 1 && x > 30,
        ).length,
      ];
    });
  await expect(controls).toContainText(
    "Spectrum and waterfall · " + (hardware ? "WebGPU" : "CPU"),
    { timeout: 10000 },
  );
  await expect
    .poll(async () => (await signal()).every((n) => n > 15))
    .toBe(true);
  console.log(await controls.locator("details").textContent());
  await page.getByRole("button", { name: "Freeze view" }).click();
  await page.waitForTimeout(120);
  const snapshot = () => plot.evaluate((c) => c.toDataURL());
  const before = await snapshot();
  await page.waitForTimeout(180);
  assert.equal(before === (await snapshot()), true, "frozen image changed");
  await page.getByRole("button", { name: "Resume view" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(async () => (await signal()).every((n) => n > 15))
    .toBe(true);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  if (hardware) {
    await page.evaluate(async () => {
      const { hardware } = await import("/src/gpu/runtime.ts");
      (await hardware("gpu", "test")).device.destroy();
    });
    await expect(controls).toContainText("Spectrum and waterfall · CPU", {
      timeout: 10000,
    });
    await expect
      .poll(async () => (await signal()).every((n) => n > 15))
      .toBe(true);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

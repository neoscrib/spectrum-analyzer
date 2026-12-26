import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
});
try {
  await mkdir("artifacts", { recursive: true });
  const page = await browser.newPage({
    serviceWorkers: "block",
    viewport: { width: 1440, height: 1024 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (e) => {
    if (e.type() === "error") console.warn(e.text().slice(0, 200));
  });
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  await page.getByLabel("Decoder", { exact: true }).selectOption("goes");
  const panel = page.getByRole("region", { name: "GOES reception" });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await expect(panel).toBeVisible();
  await expect(
    page.getByLabel("CENTER FREQUENCY", { exact: true }),
  ).toHaveValue("1694.1000");
  await button("Try GOES test signal").click();
  await expect(panel.getByText("Frame lock", { exact: true })).toBeVisible({
    timeout: 12000,
  });
  await expect(panel.locator("pre")).toContainText("Synthetic EMWIN");
  await expect(button("Loop scans")).toBeEnabled({ timeout: 10000 });
  await button("Stop test signal").click();
  await button("Loop scans").click();
  const preview = panel.locator(".goes-frame canvas");
  const first = await preview.evaluate((canvas) => canvas.toDataURL());
  await expect
    .poll(() =>
      preview.evaluate(
        (canvas, initial) => canvas.toDataURL() !== initial,
        first,
      ),
    )
    .toBe(true);
  for (const [name, ending] of [
    ["Save PNG", ".png"],
    ["Save file", ".txt"],
  ]) {
    const download = page.waitForEvent("download");
    await button(name).click();
    const file = await download;
    assert(file.suggestedFilename().endsWith(ending));
    assert.equal(await file.failure(), null);
  }
  await button("Stop loop").click();
  await expect(
    panel.locator("select[aria-label='Received image']"),
  ).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1024 });
    await panel.screenshot({ path: `artifacts/goes-${width}.png` });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await page.setViewportSize({ width: 1440, height: 1024 });
  await panel.locator("summary").filter({ hasText: "Replay GOES IQ" }).click();
  const recording = page.getByLabel("GOES IQ recording");
  const metadata = page.getByLabel("GOES replay metadata");
  await recording.setInputFiles({
    name: "silence.cu8",
    mimeType: "application/octet-stream",
    buffer: Buffer.alloc(524288, 128),
  });
  await panel.getByText("Process as fast as possible").click();
  await button("Replay GOES IQ").click();
  await expect(panel.getByText(/Replay complete/)).toBeVisible();
  await expect(panel.getByText("Waiting for imagery")).toBeVisible();
  await expect(panel.locator("pre")).toHaveCount(0);
  if (process.env.GOES_IQ) {
    if (process.env.GOES_CENTER) {
      const center = page.locator("#center");
      await center.fill(process.env.GOES_CENTER);
      await center.press("Enter");
      await expect(center).toHaveValue(
        Number(process.env.GOES_CENTER).toFixed(4),
      );
    }
    await recording.setInputFiles(process.env.GOES_IQ);
    if (process.env.GOES_META)
      await metadata.setInputFiles(process.env.GOES_META);
    if (process.env.GOES_PACED)
      await panel.getByText("Process as fast as possible").click();
    await button("Replay GOES IQ").click();
    await expect(
      panel.getByText(/Replay complete/).filter({ hasNotText: "0.109 s" }),
    ).toBeVisible({ timeout: 60000 });
    console.log(await panel.locator("dl").innerText());
    await panel.screenshot({ path: "artifacts/goes-replay.png" });
    if (process.env.GOES_NOAA) {
      await expect(panel.locator("strong")).toContainText("Complete");
      await expect(panel.locator("img")).toBeVisible();
      await expect
        .poll(() => panel.locator("img").evaluate((img) => img.naturalWidth))
        .toBeGreaterThan(0);
      // The NOAA GOES-16 channel 13 example is displayed at native 500×500.
      // Check every grayscale sample against the original LRIT payload.
      const hash = await preview.evaluate(async (canvas) => {
        const rgba = canvas
          .getContext("2d")
          .getImageData(0, 0, canvas.width, canvas.height).data;
        const pixels = rgba.filter((_, i) => i % 4 === 0);
        const bytes = await crypto.subtle.digest("SHA-256", pixels);
        return Array.from(new Uint8Array(bytes), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("");
      });
      assert.equal(
        hash,
        "488c332f76cde7ef322c21e909c9e2fe7104a1954f894ebbf3cc07f4a5a446d2",
      );
      await expect(panel.locator("dl")).toContainText("515 / 0");
      await panel.screenshot({ path: "artifacts/goes-noaa.png" });
    }
    if (process.env.GOES_17) {
      await expect(panel.locator("dl")).toContainText("618 / 0");
      await expect(panel.locator("dl")).toContainText("409 / 0");
      await expect(panel.locator("pre")).toContainText("FOUS53");
      await expect(
        panel.locator("strong").filter({ hasText: "191 / 5424 rows" }),
      ).toBeVisible();
      await panel.getByText("Fit received rows").click();
      await panel.screenshot({ path: "artifacts/goes-17.png" });
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    "GOES signal, products, scan loop, downloads, mobile layout and replay passed.",
  );
} finally {
  await browser.close();
}

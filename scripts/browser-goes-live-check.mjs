// Drive the real WebUSB read queue from a clock independent of the decoder.
// Only the RTL-SDR provider is simulated. This test requires the Vite dev server.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
});
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let intercepted = false;
  await page.route(
    "**/node_modules/.vite/deps/@jtarrio_webrtlsdr_rtlsdr__js.js*",
    (route) => {
      intercepted = true;
      return route.fulfill({
        contentType: "text/javascript",
        body: "export class RTL2832U_Provider { async get() { return window.__virtualRadio; } }",
      });
    },
  );
  const path = process.env.GOES_LIVE_IQ;
  if (path)
    await page.route("**/__goes_input.cu8", (route) => route.fulfill({ path }));
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  assert(intercepted, "Use the Vite development server for virtual WebUSB");
  await page.getByLabel("Decoder", { exact: true }).selectOption("goes");
  const center = Number(process.env.GOES_CENTER || "1694.1");
  const field = page.locator("#center");
  await field.fill(center.toFixed(4));
  await field.press("Enter");
  await expect(field).toHaveValue(center.toFixed(4));
  const duration = await page.evaluate(
    async ({ hasFile, center }) => {
      const count = 65536,
        rate = 2400000;
      const iq = hasFile
        ? new Uint8Array(await (await fetch("/__goes_input.cu8")).arrayBuffer())
        : new (await import("/src/goes/fixtures.ts")).GoesSignal(
            -21700,
            4,
          ).process(center * 1e6, rate * 6);
      let deadline,
        pos = 0;
      const noop = async () => {};
      window.__virtualRadio = {
        setSampleRate: async (r) => r,
        setFrequencyCorrection: noop,
        setCenterFrequency: noop,
        setGain: noop,
        enableBiasTee: noop,
        resetBuffer: noop,
        close: noop,
        readSamples: () => {
          deadline = (deadline ?? performance.now()) + (count * 1000) / rate;
          const data = new Uint8Array(count * 2).fill(128);
          data.set(iq.subarray(pos, pos + data.length));
          pos += data.length;
          return new Promise((resolve) =>
            setTimeout(
              () => resolve({ data: data.buffer }),
              Math.max(0, deadline - performance.now()),
            ),
          );
        },
      };
      return iq.length / (rate * 2);
    },
    { hasFile: !!path, center },
  );
  const panel = page.getByRole("region", { name: "GOES reception" });
  await page
    .getByRole("button", { name: "Connect RTL-SDR", exact: true })
    .click();
  await expect(panel.getByText("Frame lock", { exact: true })).toBeVisible({
    timeout: 5000,
  });
  const frames = panel
    .getByText("Valid / rejected frames")
    .locator("..")
    .locator("dd");
  await expect
    .poll(async () => parseInt(await frames.innerText()), {
      timeout: duration * 1000 + 1500,
    })
    .toBeGreaterThan((duration - 0.8) * 56);
  await expect(
    panel.locator("canvas[aria-label='GOES image preview']"),
  ).toBeVisible();
  await expect(panel.locator(".goes-list button").first()).toBeVisible();
  console.log(
    "Clocked virtual WebUSB at 2.4 MSPS",
    duration,
    "seconds",
    await panel.locator("dl").innerText(),
  );
  await page
    .getByRole("button", { name: "Stop receiver", exact: true })
    .click();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

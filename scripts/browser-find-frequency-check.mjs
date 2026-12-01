import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
await mkdir("artifacts", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
});
const results = {},
  errors = [];
try {
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 1450, height: 1100 },
  });
  await context.addInitScript(() => {
    localStorage.setItem(
      "spectrum-settings",
      JSON.stringify({
        decoder: "none",
        sampleRate: 2400000,
        center: 434000000,
        channel: 434000000,
        bandwidth: 200000,
        gain: 24,
        ppm: 0,
        span: 2400000,
      }),
    );
    window.__find = {
      center: 434e6,
      commands: [],
      samples: 0,
      mode: "two",
      disconnect: false,
    };
    let rate = 2400000,
      sample = 0,
      target = performance.now(),
      center = 434e6;
    const cache = new Map();
    const pattern = (active) => {
      const key = center + ":" + active + ":" + window.__find.mode;
      if (cache.has(key)) return cache.get(key);
      const out = new Int8Array(8192);
      const tones = [
        [434400000, 14],
        ...(active
          ? [
              [433920000, 42],
              ...(window.__find.mode === "two" ? [[434150000, 30]] : []),
            ]
          : []),
      ].filter(([hz]) => Math.abs(hz - center) < rate * 0.47);
      for (let n = 0; n < 4096; n++) {
        let re = 0,
          im = 0;
        for (const [hz, amp] of tones) {
          const phase =
            ((2 * Math.PI * Math.round(((hz - center) / rate) * 4096)) / 4096) *
            n;
          re += amp * Math.cos(phase);
          im += amp * Math.sin(phase);
        }
        out[2 * n] = Math.round(re);
        out[2 * n + 1] = Math.round(im);
      }
      cache.set(key, out);
      return out;
    };
    const device = {
      opened: false,
      productName: "HackRF Pro",
      configuration: { configurationValue: 1 },
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      async claimInterface() {},
      async releaseInterface() {},
      async selectConfiguration() {},
      async controlTransferOut(s, data) {
        window.__find.commands.push([s.request, s.value, s.index]);
        if (s.request === 6) rate = new DataView(data).getUint32(0, true);
        if (s.request === 16) {
          const v = new DataView(data);
          center = v.getUint32(0, true) * 1e6 + v.getUint32(4, true);
          window.__find.center = center;
        }
        if (s.request === 1 && s.value === 1) {
          target = performance.now();
          sample = 0;
        }
        return { status: "ok", bytesWritten: data?.byteLength ?? 0 };
      },
      async controlTransferIn(s) {
        window.__find.commands.push([s.request, s.index]);
        return {
          status: "ok",
          data: new DataView(new Uint8Array([s.request === 14 ? 5 : 1]).buffer),
        };
      },
      async transferIn(_, length) {
        target += (length / 2 / rate) * 1000;
        await new Promise((resolve) =>
          setTimeout(resolve, Math.max(0, target - performance.now())),
        );
        if (window.__find.disconnect) throw Error("USB disconnected");
        const prompt =
          document.querySelector('#find-frequency [role="status"]')
            ?.textContent ?? "";
        const active =
          (window.__find.mode !== "none" && prompt.startsWith("Trigger")) ||
          window.__find.mode === "always";
        const idle = pattern(false),
          signal = pattern(active),
          iq = new Int8Array(length);
        let seed = sample + 1;
        for (let i = 0; i < length; i += 2) {
          const n = sample++,
            j = (n % 4096) * 2;
          // 12 ms intermittent transmission every 180 ms while triggered.
          const burst = n % 432000 < 28800,
            p = active && burst ? signal : idle;
          seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
          const phase = n % 432000;
          const envelope = burst
            ? Math.min(1, phase / 4800, (28800 - phase) / 4800)
            : 0;
          iq[i] =
            Math.round(idle[j] + (p[j] - idle[j]) * envelope) +
            ((seed >>> 28) - 8);
          iq[i + 1] =
            Math.round(idle[j + 1] + (p[j + 1] - idle[j + 1]) * envelope) +
            (((seed >>> 24) & 15) - 8);
        }
        window.__find.samples += length / 2;
        return { status: "ok", data: new DataView(iq.buffer) };
      },
    };
    Object.defineProperty(navigator, "usb", {
      configurable: true,
      value: { requestDevice: async () => device },
    });
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  await page.getByLabel("Radio source", { exact: true }).selectOption("hackrf");
  await page
    .getByRole("button", { name: "Connect HackRF", exact: true })
    .click();
  await expect(
    page.getByText("HackRF Pro connected", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Find Frequency", exact: true })
    .click();
  const panel = page.getByRole("region", {
    name: "Find Frequency",
    exact: true,
  });
  // Multiple overlapping/duplicate ranges must not produce duplicate candidates.
  await panel.getByLabel("Range 1 start MHz").fill("433.7");
  await panel.getByLabel("Range 1 end MHz").fill("434.5");
  await panel.getByRole("button", { name: "Add range", exact: true }).click();
  await panel.getByLabel("Range 2 start MHz").fill("433.8");
  await panel.getByLabel("Range 2 end MHz").fill("434.4");
  await panel.getByLabel("Search fixed gain dB").fill("22");
  await panel
    .getByRole("button", { name: "Measure background", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "Start discovery", exact: true }),
  ).toBeVisible({ timeout: 20000 });
  await expect(
    page.getByLabel("CENTER FREQUENCY", { exact: true }),
  ).toBeDisabled();
  await panel
    .getByRole("button", { name: "Start discovery", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "Confirm candidates", exact: true }),
  ).toBeVisible({ timeout: 20000 });
  const rows = panel.locator("tbody tr");
  results.discovery = await rows.allTextContents();
  assert.equal(await rows.count(), 2, JSON.stringify(results.discovery));
  results.frequenciesHz = results.discovery.map(
    (r) => Number(r.match(/(\d{3}\.\d+) MHz/)[1]) * 1e6,
  );
  assert(results.frequenciesHz.some((hz) => Math.abs(hz - 433920000) < 3000));
  assert(results.frequenciesHz.some((hz) => Math.abs(hz - 434150000) < 3000));
  assert(!results.discovery.join(" ").includes("434.4 MHz"));
  await page.screenshot({
    path: "artifacts/find-frequency-shortlist.png",
    fullPage: true,
  });
  if (!process.env.FIND_DISCOVERY_ONLY) {
    await panel
      .getByRole("button", { name: "Confirm candidates", exact: true })
      .click();
    await expect(panel.getByRole("status")).toHaveText(
      "2 signals followed your prompts.",
      { timeout: 150000 },
    );
    results.confirmed = await rows.allTextContents();
    assert(
      results.confirmed.every(
        (r) =>
          r.includes("5 of 5 trigger") &&
          r.includes("0 of 5 idle") &&
          r.includes("Same absolute frequency"),
      ),
    );
    await page.screenshot({
      path: "artifacts/find-frequency-results.png",
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 393, height: 900 });
  await page.screenshot({
    path: "artifacts/find-frequency-results-mobile.png",
    fullPage: true,
  });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1450, height: 1100 });
  // Use frequency returns to the normal spectrum-only receiver and recording tools.
  await rows
    .first()
    .getByRole("button", { name: "Use frequency", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "Find Frequency", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Decoder", { exact: true })).toHaveValue("none");
  await expect(
    page.getByRole("button", { name: "Record IQ", exact: true }),
  ).toBeEnabled();
  const normalCenter = await page
    .getByLabel("CENTER FREQUENCY", { exact: true })
    .inputValue();
  results.tunedCenter = normalCenter;
  // Cancel during acquisition restores tuning and gain.
  await page
    .getByRole("button", { name: "Find Frequency", exact: true })
    .click();
  await panel
    .getByRole("button", { name: "Measure background", exact: true })
    .click();
  await panel
    .getByRole("button", { name: "Cancel search", exact: true })
    .click();
  await expect(panel.getByRole("status")).toHaveText("Search canceled.");
  await expect(
    page.getByLabel("CENTER FREQUENCY", { exact: true }),
  ).toHaveValue(normalCenter);
  await expect(
    page.getByRole("button", { name: "Stop receiver", exact: true }),
  ).toBeEnabled();
  const commands = await page.evaluate(() => window.__find.commands);
  assert.deepEqual(commands.filter((c) => c[0] === 19).at(-1), [19, 24]);
  assert.deepEqual(commands.filter((c) => c[0] === 20).at(-1), [20, 0]);
  results.cancelRestored = true;
  // No trigger-dependent signal: a persistent station and noise alone must not
  // produce a repeatable result. Discovery can then be repeated or ranges edited.
  await page.evaluate(() => {
    window.__find.mode = "none";
  });
  await panel
    .getByRole("button", { name: "Measure background", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "Start discovery", exact: true }),
  ).toBeVisible({ timeout: 20000 });
  await panel
    .getByRole("button", { name: "Start discovery", exact: true })
    .click();
  await expect(panel.getByRole("status")).toHaveText(
    "No clear activity change found.",
    { timeout: 25000 },
  );
  await expect(
    panel.getByRole("button", { name: "Repeat discovery", exact: true }),
  ).toBeVisible();
  results.noResult = true;
  await panel
    .getByRole("button", { name: "Cancel search", exact: true })
    .click();

  await page.setViewportSize({ width: 393, height: 900 });
  await page.screenshot({
    path: "artifacts/find-frequency-mobile.png",
    fullPage: true,
  });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page
    .getByRole("button", { name: "Stop receiver", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Connect HackRF", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Connect HackRF", exact: true })
    .click();

  // Unplug mid-sweep, preserve the original settings, then reconnect normally.
  await panel
    .getByRole("button", { name: "Measure background", exact: true })
    .click();
  await page.evaluate(() => {
    window.__find.disconnect = true;
  });
  await expect(
    page.getByRole("button", { name: "Connect HackRF", exact: true }),
  ).toBeEnabled({ timeout: 15000 });
  await expect(
    page.getByLabel("CENTER FREQUENCY", { exact: true }),
  ).toHaveValue(normalCenter);
  await page.evaluate(() => {
    window.__find.disconnect = false;
  });
  await page
    .getByRole("button", { name: "Connect HackRF", exact: true })
    .click();
  await expect(
    page.locator(".receiver-panel .receiver-details strong"),
  ).toHaveText("HackRF Pro");
  await expect(
    page.getByRole("button", { name: "Stop receiver", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Stop receiver", exact: true })
    .click();
  results.disconnectRestored = true;
  assert.deepEqual(errors, []);
  await writeFile(
    "artifacts/find-frequency-browser-results.json",
    JSON.stringify({ ...results, errors }, null, 2),
  );
  console.log(results);
} finally {
  await browser.close();
}

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

// Generate with npm run test:armer-phase2 first.
const iq = await readFile("artifacts/armer-phase2.cu8");
let position = 0;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
});
try {
  const context = await browser.newContext({
    serviceWorkers: "block",
    timezoneId: "America/Chicago",
    viewport: { width: 1440, height: 1120 },
  });
  const page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.exposeFunction("__phase2Iq", () => {
    if (position >= iq.length) position = 0;
    const part = iq.subarray(position, position + 131072);
    position += part.length;
    return part.toString("base64");
  });
  await page.addInitScript(() => {
    const Worker = window.Worker;
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        const seen = new Set();
        this.addEventListener("message", ({ data }) => {
          // Simulate joining on an update that carries no encryption flag.
          // Later voice evidence must resolve the original history row.
          for (const output of data.events ?? []) {
            const event = output.event;
            if (
              output.protocol === "armer" &&
              event?.kind === "grant" &&
              event.callId != null &&
              !seen.has(event.callId)
            ) {
              seen.add(event.callId);
              event.encrypted = null;
              window.__pendingGrants = (window.__pendingGrants ?? 0) + 1;
            }
          }
        });
      }
      postMessage(message, ...rest) {
        this.sends ??= Promise.resolve();
        this.sends = this.sends.then(async () => {
          if (message.type === "test") {
            const bytes = Uint8Array.from(
              atob(await window.__phase2Iq()),
              (s) => s.charCodeAt(0),
            );
            super.postMessage(
              { type: "iq", data: bytes.buffer, revision: message.revision },
              [bytes.buffer],
            );
          } else super.postMessage(message, ...rest);
        });
      }
    };
    const Audio = window.AudioContext;
    window.AudioContext = class extends Audio {
      createGain() {
        const gain = super.createGain(),
          analyzer = this.createAnalyser();
        gain.connect(analyzer);
        window.__phase2Audio = analyzer;
        return gain;
      }
    };
  });
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  await page.getByLabel("Decoder", { exact: true }).selectOption("armer");
  const beforeStart = Date.now();
  await page
    .getByRole("button", { name: "Try ARMER test signal", exact: true })
    .click();
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  const now = page.getByRole("region", { name: "Now Playing", exact: true });
  await expect(now.locator('[data-state="playing"]')).toHaveCount(2, {
    timeout: 20000,
  });
  await expect(now).toContainText("Phase II · slot 1");
  await expect(now).toContainText("Phase II · slot 2");
  await expect(now.locator("[data-talkgroup='6620']")).toContainText(
    "852.750000",
  );
  await expect(now.locator("[data-talkgroup='6640']")).toContainText(
    "852.750000",
  );
  await expect
    .poll(() =>
      page.evaluate(() => {
        const a = window.__phase2Audio,
          samples = new Float32Array(a.fftSize);
        a.getFloatTimeDomainData(samples);
        return Math.sqrt(
          samples.reduce((sum, s) => sum + s * s, 0) / samples.length,
        );
      }),
    )
    .toBeGreaterThan(0.001);
  const recent = page.getByRole("region", {
    name: "Recent calls",
    exact: true,
  });
  await expect(recent.getByRole("table")).toBeVisible();
  await expect(
    recent.getByRole("columnheader", { name: "Time (UTC)" }),
  ).toBeVisible();
  await expect(
    recent.getByRole("columnheader", { name: "Duration" }),
  ).toBeVisible();
  const rows = recent.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  for (const tg of [6620, 6640]) {
    const row = rows.filter({ hasText: String(tg) });
    await expect(row).toContainText("voice");
    await expect(row).toContainText("Unencrypted");
    const time = row.locator("time");
    const start = await time.getAttribute("datetime");
    assert(
      Date.parse(start) >= beforeStart - 500 && Date.parse(start) <= Date.now(),
    );
    await expect(time).toHaveText(start.slice(11, 19) + "Z");
    const duration = row.getByRole("cell").nth(1);
    const initial = parseFloat(await duration.innerText());
    await expect
      .poll(async () => parseFloat(await duration.innerText()))
      .toBeGreaterThan(initial);
    await expect(time).toHaveAttribute("datetime", start);
  }
  await expect(rows).toHaveCount(2);
  await expect
    .poll(() => page.evaluate(() => window.__pendingGrants ?? 0))
    .toBeGreaterThanOrEqual(2);
  await expect
    .poll(() =>
      recent.getByRole("cell", { name: "Pending", exact: true }).count(),
    )
    .toBe(0);
  assert(
    await now.evaluate(
      (el) =>
        el.nextElementSibling?.getAttribute("aria-label") === "Recent calls",
    ),
  );
  const heights = await recent
    .locator("tbody tr")
    .evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().height));
  assert(
    heights.every((h) => h <= 35),
    "History must use compact rows",
  );
  await now
    .getByRole("button", { name: "Mute audio for talkgroup 6620", exact: true })
    .click();
  await expect(
    now.locator("[data-talkgroup='6620'] [data-state='muted']"),
  ).toBeVisible();
  await expect(
    now.locator("[data-talkgroup='6640'] [data-state='playing']"),
  ).toBeVisible();
  await page
    .locator(".armer-panel")
    .screenshot({ path: "artifacts/armer-phase2-desktop.png" });
  await page.setViewportSize({ width: 393, height: 851 });
  await expect(recent.getByRole("table")).toBeVisible();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await recent.screenshot({ path: "artifacts/armer-recent-calls-mobile.png" });
  assert.deepEqual(errors, []);
  await writeFile(
    "artifacts/armer-phase2-browser.json",
    JSON.stringify(
      {
        twoSlotsPlaying: true,
        independentMute: true,
        compactHistory: true,
        historyOrder: true,
        mobileOverflow: false,
      },
      null,
      2,
    ),
  );
  console.log(
    "Phase II browser audio, two-slot status, mute and compact desktop/mobile history passed.",
  );
} finally {
  await browser.close();
}

import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const url = process.env.APP_URL || "http://127.0.0.1:18096";
await mkdir("artifacts", { recursive: true });
const profile = await mkdtemp(resolve("artifacts/go-server-profile-"));
const context = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
  serviceWorkers: "allow",
});
const errors = [],
  results = { url };
try {
  await context.addInitScript(() => {
    window.__server = { audioSamples: 0, audioPower: 0 };
    const Native = window.Worker;
    window.Worker = class extends Native {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", ({ data }) => {
          for (const event of data.events ?? [])
            if (event.type === "audio") {
              window.__server.audioSamples += event.samples.length;
              for (const s of event.samples)
                window.__server.audioPower += s * s;
            }
        });
      }
    };
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const response = await page.goto(url);
  assert.equal(response.status(), 200);
  assert.equal(response.headers()["permissions-policy"], "usb=(self)");
  await expect(page.getByLabel("Radio source", { exact: true })).toBeVisible();
  const http = await page.evaluate(async () => {
    const check = async (path) => {
      const r = await fetch(path);
      return {
        path,
        status: r.status,
        cache: r.headers.get("cache-control"),
        type: r.headers.get("content-type"),
      };
    };
    const script = document
      .querySelector('script[type="module"]')
      .getAttribute("src");
    return Promise.all(
      [
        "/healthz",
        "/api/armer/aliases",
        "/api/unknown",
        "/assets/missing.js",
        "/sw.js",
        "/manifest.webmanifest",
        script,
      ].map(check),
    );
  });
  assert(
    http
      .find((r) => r.path === "/api/armer/aliases")
      .type.startsWith("application/json"),
  );
  assert.equal(http.find((r) => r.path === "/api/unknown").status, 404);
  assert.equal(http.find((r) => r.path === "/assets/missing.js").status, 404);
  assert.equal(
    http.find((r) => r.path.startsWith("/assets/") && r.status === 200).cache,
    "public, max-age=31536000, immutable",
  );
  assert.equal(http.find((r) => r.path === "/sw.js").cache, "no-cache");
  assert.equal(
    http.find((r) => r.path === "/manifest.webmanifest").type,
    "application/manifest+json",
  );
  results.http = http;
  await page.getByRole("button", { name: "Install app", exact: true }).click();
  await expect(
    page
      .getByRole("status", { name: "Offline app availability" })
      .filter({ hasText: "Offline ready" }),
  ).toBeVisible({ timeout: 30000 });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const cache = await page.evaluate(async () => {
    const entries = [];
    for (const name of await caches.keys()) {
      for (const r of await (await caches.open(name)).keys())
        entries.push(new URL(r.url).pathname);
    }
    return {
      count: entries.length,
      wasm: entries.filter((p) => p.endsWith(".wasm")).length,
      api: entries.some((p) => p.startsWith("/api")),
    };
  });
  assert(cache.wasm >= 11);
  assert(!cache.api);
  results.cache = cache;
  await page
    .getByRole("button", { name: "Close app options", exact: true })
    .click();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByLabel("Radio source", { exact: true })).toBeVisible();
  await page.getByLabel("Decoder", { exact: true }).selectOption("wfm");
  await page.locator(".receiver-panel .test-button").click();
  await expect(
    page.getByRole("button", { name: "Play audio", exact: true }),
  ).toBeEnabled({ timeout: 15000 });
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await page.waitForFunction(
    () => window.__server.audioSamples > 48000,
    {},
    { timeout: 15000 },
  );
  const audio = await page.evaluate(() => window.__server);
  assert(audio.audioPower > 1);
  results.offlineAudio = audio;
  await expect(page.getByRole("alert")).not.toBeVisible();
  await page
    .getByRole("button", { name: "Stop test signal", exact: true })
    .click();
  await page.screenshot({
    path: "artifacts/combined-server-browser.png",
    fullPage: true,
  });
  assert.deepEqual(errors, []);
  results.errors = errors;
  await writeFile(
    "artifacts/combined-server-browser.json",
    JSON.stringify(results, null, 2),
  );
  console.log(results);
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

// Synthetic C4FM through the real USB queue and decoder workers. Only the USB
// provider is replaced; no physical receiver or remote server is contacted.
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
});
try {
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 1440, height: 1100 },
  });
  let intercepted = false;
  await context.route(
    "**/node_modules/.vite/deps/@jtarrio_webrtlsdr_rtlsdr__js.js*",
    (route) => {
      intercepted = true;
      return route.fulfill({
        contentType: "text/javascript",
        body: "export class RTL2832U_Provider { async get() { return window.__makeRadio(); } }",
      });
    },
  );
  await context.addInitScript(() => {
    localStorage.setItem("spectrum-show-rf-plots", "false");
    localStorage.setItem(
      "spectrum-settings",
      JSON.stringify({
        decoder: "armer",
        center: 852400000,
        channel: 853075000,
        bandwidth: 12500,
        armerAutoCenter: false,
      }),
    );
    localStorage.setItem(
      "spectrum-armer-v1",
      JSON.stringify({
        defaultListen: true,
        autoControl: true,
        siteName: "Generated fixture",
        controls: [853075000, 853875000],
        rules: [
          {
            id: 6620,
            name: "Keep this alias",
            group: "test",
            listen: false,
            origin: "manual",
          },
        ],
        radioAliases: [],
      }),
    );
    window.__controlRf = 853075000;
    window.__controlMoves = [];
    let recording = false;
    const Native = window.Worker;
    window.Worker = class extends Native {
      postMessage(message, ...rest) {
        if (message.type === "recording") recording = message.id > 0;
        if (message.type === "configure")
          window.__controlMoves.push({
            center: message.settings.center,
            channel: message.settings.channel,
            recording,
          });
        super.postMessage(message, ...rest);
      }
    };
    window.__makeRadio = async () => {
      const module = await import("/src/wasm/p25.js");
      await module.default();
      const source = new module.P25TestSource();
      let center = 852400000,
        deadline;
      const noop = async () => {};
      return {
        setSampleRate: async (rate) => rate,
        setFrequencyCorrection: noop,
        setGain: noop,
        enableBiasTee: noop,
        setCenterFrequency: async (frequency) => {
          center = frequency;
        },
        resetBuffer: noop,
        close: async () => source.free(),
        readSamples: (count) => {
          deadline = (deadline ?? performance.now()) + count / 2400;
          return new Promise((resolve) =>
            setTimeout(
              () => {
                // Translate the fixture's RF control carrier; its CRC-valid site
                // information remains generated test data, not a real site update.
                const data = source.process(
                  center + 853075000 - window.__controlRf,
                  count,
                );
                resolve({ data: data.buffer });
              },
              Math.max(0, deadline - performance.now()),
            ),
          );
        },
      };
    };
  });
  const page = await context.newPage(),
    errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  assert(
    intercepted,
    "Requires Vite development server; never open real USB hardware",
  );
  await page
    .getByRole("button", { name: "Connect RTL-SDR", exact: true })
    .click();
  await expect(page.getByTestId("p25-control-row")).toBeVisible({
    timeout: 15000,
  });
  const control = page.getByLabel("Control frequency", { exact: true });
  const search = page.getByLabel("Automatically find control channel", {
    exact: true,
  });
  await expect(search).toBeChecked();
  await page.getByLabel("Recording format").selectOption("iq");
  await page
    .getByLabel("Save destination", { exact: true })
    .selectOption("download");
  await page
    .getByLabel("Recording duration", { exact: true })
    .selectOption("10");
  await page.getByRole("button", { name: "Record IQ", exact: true }).click();
  await page.evaluate(() => {
    window.__controlRf = 853875000;
  });
  await expect(page.getByTestId("p25-control-search")).toContainText(
    "paused while recording",
  );
  await new Promise((resolve) => setTimeout(resolve, 7500));
  await expect(control).toHaveValue("853.0750");
  assert.deepEqual(await page.evaluate(() => window.__controlMoves), []);
  await expect(
    page.getByRole("button", { name: "Download SigMF metadata", exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await expect(control).toHaveValue("853.8750", { timeout: 18000 });
  await expect(page.getByTestId("p25-control-row")).toBeVisible({
    timeout: 10000,
  });
  await expect(page.getByTestId("p25-control-search")).toContainText(
    "Control locked on 853.8750",
  );
  const moves = await page.evaluate(() => window.__controlMoves);
  assert.equal(moves.length, 1);
  assert(moves.every((move) => !move.recording));
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("spectrum-p25-v1")).sites[0],
  );
  assert.equal(saved.rules[0].name, "Keep this alias");
  assert.equal(saved.rules[0].listen, false);
  await search.uncheck();
  await page.evaluate(() => {
    window.__controlRf = 853075000;
  });
  await new Promise((resolve) => setTimeout(resolve, 8000));
  await expect(control).toHaveValue("853.8750");
  assert.equal((await page.evaluate(() => window.__controlMoves)).length, 1);
  await page
    .getByRole("button", { name: "Stop receiver", exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 1100 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await mkdir("artifacts/p25-control-search", { recursive: true });
  await page.screenshot({
    path: "artifacts/p25-control-search/mobile.png",
    fullPage: true,
  });
  assert.deepEqual(errors, []);
  await expect(page.getByRole("alert")).not.toBeVisible();
  await writeFile(
    "artifacts/p25-control-search/results.json",
    JSON.stringify({ moves, saved, errors }, null, 2),
  );
  console.log(
    "P25 Trunking control search: real C4FM recovery after carrier change, recording pause, alias/listen preservation, disable, stop and mobile checks passed",
  );
  await context.close();
} finally {
  await browser.close();
}

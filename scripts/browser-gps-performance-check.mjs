import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {stripTypeScriptTypes} from "node:module";
import {chromium} from "@playwright/test";

// Real live USB queues and workers, with only the USB device replaced. Input
// arrives independently at 2.4 MSPS. Slow the native calls themselves: CDP page
// throttling does not reliably throttle dedicated workers on all Chrome builds.
const slowdown = Number(process.env.GPS_CPU_SLOWDOWN || 12);
assert(Number.isFinite(slowdown) && slowdown >= 1);
const seconds = Number(process.env.GPS_LIVE_SECONDS || 12);
const baseline = process.env.GPS_BASELINE_DIR;
const variants = [
  ...(baseline ? ["baseline"] : []),
  "simd",
  "scalar-fallback",
  "worker-fallback"
];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true
});
const results = [];
let seed = 123456;
const iq = Uint8Array.from({length: 65536 * 2}, () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return 112 + (seed >>> 27);
});
try {
  for (const variant of variants) {
    const context = await browser.newContext({serviceWorkers: "block"});
    let intercepted = false;
    if (variant === "worker-fallback") {
      // Simulate a browser that cannot start the nested worker.
      await context.route(
        /\/src\/dsp\/gps-search\.ts(?:\?|$)/,
        async (route) => {
          // Chromium can fetch nested worker entry scripts outside page routes.
          // Fail construction in the decoder realm instead.
          const response = await route.fetch();
          await route.fulfill({
            response,
            body:
              (await response.text()) +
              '\nglobalThis.Worker = class { constructor() { throw Error("Nested workers disabled for test"); } };'
          });
        }
      );
    }
    await context.route(
      "**/node_modules/.vite/deps/@jtarrio_webrtlsdr_rtlsdr__js.js*",
      (route) => {
        intercepted = true;
        return route.fulfill({
          contentType: "text/javascript",
          body: "export class RTL2832U_Provider { async get() { return window.__virtualRadio; } }"
        });
      }
    );
    if (variant === "baseline") {
      // Explicitly choose the revision matching GPS_BASELINE_DIR, never guess
      // that the current Git HEAD still contains the old scheduling policy.
      assert(
        process.env.GPS_BASELINE_REV,
        "Set GPS_BASELINE_REV for baseline testing"
      );
      const source = execFileSync(
        "git",
        ["show", `${process.env.GPS_BASELINE_REV}:src/dsp/gps-plugin.ts`],
        {encoding: "utf8"}
      );
      const oldPlugin = stripTypeScriptTypes(source)
        .replace('"../wasm/gps"', '"/src/wasm/gps.js"')
        .replace('"../gps/model"', '"/src/gps/model.ts"');
      await context.route(/\/src\/dsp\/gps-plugin\.ts(?:\?|$)/, (route) =>
        route.fulfill({contentType: "text/javascript", body: oldPlugin})
      );
    }
    await context.route(
      /\/src\/wasm\/gps(?:_simd)?(?:\.js|_bg\.wasm)(?:\?|$)/,
      async (route) => {
        const file = new URL(route.request().url()).pathname.split("/").pop();
        if (variant === "scalar-fallback" && file === "gps_simd_bg.wasm") {
          return route.abort();
        }
        let body =
          variant === "baseline"
            ? await readFile(resolve(baseline, file))
            : await (await route.fetch()).body();
        if (file.endsWith(".js")) {
          body = Buffer.concat([
            body,
            Buffer.from(`
          const methods = ["process", "search", "status"].map(key => [GpsReceiver.prototype, key]);
          if (typeof GpsSearch !== "undefined") methods.push([GpsSearch.prototype, "step"]);
          for (const [target, method] of methods) {
            const native = target[method];
            target[method] = function(...args) {
              const start = performance.now(), result = native.apply(this, args);
              const cost = performance.now() - start;
              while (performance.now() - start < cost * ${slowdown}) {}
              return result;
            };
          }
        `)
          ]);
        }
        return route.fulfill({
          contentType: file.endsWith(".js")
            ? "text/javascript"
            : "application/wasm",
          body
        });
      }
    );
    await context.addInitScript(
      ({encoded}) => {
        localStorage.setItem("spectrum-show-rf-plots", "false");
        localStorage.setItem(
          "spectrum-settings",
          JSON.stringify({
            decoder: "gps",
            center: 1575420000,
            channel: 1575420000,
            bandwidth: 2046000,
            sampleRate: 2400000
          })
        );
        const block = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
        let deadline;
        const noop = async () => {};
        window.__virtualRadio = {
          setSampleRate: async (rate) => rate,
          setFrequencyCorrection: noop,
          setCenterFrequency: noop,
          setGain: noop,
          enableBiasTee: noop,
          resetBuffer: noop,
          close: noop,
          readSamples: () => {
            deadline = (deadline ?? performance.now()) + 65536 / 2400;
            return new Promise((resolve) =>
              setTimeout(
                () => resolve({data: block.slice().buffer}),
                Math.max(0, deadline - performance.now())
              )
            );
          }
        };
        window.__liveGps = {samples: 0, frames: 0, cpu: [], batch: null};
        const Native = window.Worker;
        window.Worker = class extends Native {
          constructor(...args) {
            super(...args);
            this.addEventListener("message", ({data}) => {
              if (data.type !== "processed") {
                return;
              }
              window.__liveGps.samples += data.samples;
              window.__liveGps.frames++;
              window.__liveGps.cpu.push(
                (data.elapsed / (data.samples / 2400)) * 100
              );
              for (const event of data.events) {
                if (event.type === "telemetry" && event.protocol === "gps") {
                  window.__liveGps.batch = event.batch;
                }
              }
            });
          }
        };
      },
      {encoded: Buffer.from(iq).toString("base64")}
    );
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
    assert(
      intercepted,
      "Requires Vite dev server; never access real USB hardware"
    );
    await page
      .getByRole("button", {name: "Connect RTL-SDR", exact: true})
      .click();
    const start = Date.now();
    let overload = false;
    while (Date.now() - start < seconds * 1000) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      const alerts = await page.getByRole("alert").allTextContents();
      overload = alerts.some((t) => /DSP could not keep up/.test(t));
      if (overload) {
        break;
      }
      assert(!alerts.some((t) => /failed|error/i.test(t)), alerts.join("; "));
    }
    const live = await page.evaluate(() => window.__liveGps);
    const result = {
      variant,
      nativeCostMultiplier: slowdown,
      wallSeconds: (Date.now() - start) / 1000,
      rfSeconds: live.samples / 2400000,
      frames: live.frames,
      overload,
      meanCpuPercent: live.cpu.reduce((s, v) => s + v, 0) / live.cpu.length,
      gaps: live.batch?.gaps,
      searched: live.batch?.acquisition.searched,
      runtime: live.batch?.runtime,
      errors
    };
    results.push(result);
    console.log(JSON.stringify(result));
    assert.deepEqual(errors, []);
    if (variant === "baseline") {
      assert(
        overload,
        "Baseline did not reproduce overload; increase GPS_CPU_SLOWDOWN"
      );
    } else {
      assert(!overload, `${variant}: overloaded`);
      assert(result.rfSeconds > seconds - 2, `${variant}: input fell behind`);
      assert.equal(result.gaps, 0, `${variant}: hidden RF gaps`);
      assert(result.searched > 0, `${variant}: acquisition starved`);
      assert.equal(live.batch.fix, null);
      assert.equal(
        result.runtime.acquisitionMode,
        variant === "worker-fallback" ? "fallback" : "worker"
      );
      if (variant === "worker-fallback") {
        assert(result.runtime.acquisitionError);
      }
      assert(live.batch.acquisitionMs > 0);
      assert.equal(
        result.runtime.engine,
        variant === "scalar-fallback" ? "scalar" : "simd"
      );
      await page
        .getByRole("button", {name: "Stop receiver", exact: true})
        .click();
    }
    await context.close();
  }
} finally {
  await mkdir("artifacts/gps-performance", {recursive: true});
  await writeFile(
    "artifacts/gps-performance/live.json",
    JSON.stringify(results, null, 2)
  );
  await browser.close();
}

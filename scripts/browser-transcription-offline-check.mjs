import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat, mkdir, writeFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { speechModels } from "../src/transcription/models.ts";

const root = resolve("dist"),
  mime = {
    ".js": "text/javascript",
    ".wasm": "application/wasm",
    ".html": "text/html",
    ".css": "text/css",
    ".json": "application/json",
    ".webmanifest": "application/manifest+json",
    ".woff2": "font/woff2",
    ".png": "image/png",
    ".svg": "image/svg+xml",
  };
let requests = 0;
const server = createServer(async (req, res) => {
  requests++;
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
  const path = new URL(req.url, "http://localhost").pathname;
  if (path.startsWith("/fixture-model/")) {
    const id = path.split("/").at(-1),
      model = speechModels.find((m) => m.id === id);
    if (!model) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Length": model.bytes,
      "Access-Control-Allow-Origin": "*",
    });
    createReadStream(`artifacts/whisper/models/${id}.bin`)
      .on("error", () => res.destroy())
      .pipe(res);
    return;
  }
  const file = resolve(root, "." + (path === "/" ? "/index.html" : path));
  if (!file.startsWith(root + "/")) {
    res.writeHead(404).end();
    return;
  }
  try {
    const info = await stat(file);
    if (!info.isFile()) throw Error();
    res.writeHead(200, {
      "Content-Type": mime[extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const hardware = process.env.GPU_HARDWARE === "1";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: !hardware,
  args: process.env.GPU_FLAGS?.split(" ").filter(Boolean),
});
try {
  const context = await browser.newContext(),
    page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.route("https://huggingface.co/**", (route) => {
    const model = speechModels.find((m) => m.url === route.request().url());
    return model
      ? route.fulfill({
          status: 302,
          headers: {
            location: `${url}/fixture-model/${model.id}`,
            "access-control-allow-origin": "*",
          },
        })
      : route.abort();
  });
  await page.goto(url);
  await page.getByRole("button", { name: "Install app", exact: true }).click();
  await expect(
    page.getByRole("status", { name: "Offline app availability" }),
  ).toContainText("Offline ready", { timeout: 30000 });
  await page.getByRole("button", { name: "Close app options" }).click();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  let panel = page.getByRole("region", {
    name: "Local transcription",
    exact: true,
  });
  await panel
    .getByRole("button", { name: "Local transcription", exact: true })
    .click();
  await panel
    .getByText("Models & transcription settings", { exact: true })
    .click();
  await panel
    .getByLabel("Speech model", { exact: true })
    .selectOption("tiny.en-q5_1");
  await panel
    .getByRole("button", { name: "Download selected model", exact: true })
    .click();
  await expect(
    panel.getByRole("button", {
      name: "Delete cached tiny.en-q5_1",
      exact: true,
    }),
  ).toBeVisible({ timeout: 30000 });
  await panel
    .getByRole("button", { name: "Download VAD model", exact: true })
    .click();
  await expect(
    panel.getByRole("button", {
      name: "Delete cached silero-v6.2.0",
      exact: true,
    }),
  ).toBeVisible({ timeout: 30000 });
  await panel.getByLabel("Save transcript history on this device").check();
  await panel
    .getByRole("button", { name: "Apply transcription settings", exact: true })
    .click();
  await expect(
    panel.getByRole("button", {
      name: "Apply transcription settings",
      exact: true,
    }),
  ).toBeEnabled();
  // Remove the network server entirely, including service-worker update paths.
  // CDP's offline emulation alone does not govern every browser SW request.
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  const before = requests;
  await context.setOffline(true);
  await page.reload();
  panel = page.getByRole("region", {
    name: "Local transcription",
    exact: true,
  });
  await panel
    .getByRole("button", { name: "Local transcription", exact: true })
    .click();
  await expect(
    panel.getByLabel("Enable local transcription"),
  ).not.toBeChecked();
  await page
    .getByLabel("DSP acceleration")
    .selectOption(hardware ? "gpu" : "cpu");
  await panel.getByLabel("Enable local transcription").check();
  await expect(panel.getByTestId("speech-phase")).toHaveText("ready", {
    timeout: 30000,
  });
  if (hardware)
    await expect(page.locator(".acceleration-control")).toContainText(
      "Whisper · tiny.en-q5_1 · WebGPU",
    );
  await panel
    .getByText("Performance & local WAV benchmark", { exact: true })
    .click();
  await panel
    .getByLabel("Benchmark speech WAV")
    .setInputFiles("fixtures/transcription/jfk.wav");
  await expect(panel.getByTestId("transcript-row")).toContainText(/country/i, {
    timeout: 60000,
  });
  await expect(panel.getByTestId("transcript-row")).toContainText("completed");
  await panel.getByLabel("Enable local transcription").uncheck();
  await page.reload();
  panel = page.getByRole("region", {
    name: "Local transcription",
    exact: true,
  });
  await panel
    .getByRole("button", { name: "Local transcription", exact: true })
    .click();
  await expect(panel.getByTestId("transcript-row")).toContainText(/country/i);
  const text = await panel.getByTestId("transcript-row").innerText();
  assert.equal(
    requests,
    before,
    "Offline transcription fetched a network resource",
  );
  assert.deepEqual(errors, []);
  await panel
    .getByRole("button", { name: "Clear transcript history", exact: true })
    .click();
  await expect(panel.getByTestId("transcript-row")).toHaveCount(0);
  await mkdir("artifacts/transcription", { recursive: true });
  await writeFile(
    "artifacts/transcription/offline-results.json",
    JSON.stringify(
      { text, networkRequestsDuringOffline: requests - before, errors },
      null,
      2,
    ),
  );
  console.log(
    "Production offline Whisper inference, cold workers, cached models, reload persistence and deletion passed",
  );
  await context.close();
} finally {
  await browser.close();
  if (server.listening) server.close();
}

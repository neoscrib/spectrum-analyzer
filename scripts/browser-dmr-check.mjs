import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { chromium, expect } from "@playwright/test";
const dir = "artifacts/dmr";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
});
const page = await browser.newPage({
  serviceWorkers: "block",
  viewport: { width: 1440, height: 1120 },
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(12000);
const panel = page.getByLabel("DMR reception", { exact: true });
async function save(name, file) {
  const next = page.waitForEvent("download");
  await panel.getByRole("button", { name, exact: true }).click();
  const path = dir + "/" + file;
  await (await next).saveAs(path);
  return path;
}
async function json(name, file) {
  return JSON.parse(await readFile(await save(name, file), "utf8"));
}
try {
  // Measure the browser output downstream of the worklet and volume fader.
  await page.addInitScript(() => {
    const Native = window.AudioContext;
    window.AudioContext = class extends Native {
      createGain() {
        const gain = super.createGain();
        const a = this.createAnalyser();
        a.fftSize = 4096;
        a.smoothingTimeConstant = 0;
        gain.connect(a);
        window.dmrTones = () => {
          const bins = new Float32Array(a.frequencyBinCount);
          a.getFloatFrequencyData(bins);
          return [1000, 1500].map(
            (hz) => bins[Math.round((hz * a.fftSize) / this.sampleRate)] > -75,
          );
        };
        return gain;
      }
    };
  });
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  await page.getByLabel("Decoder", { exact: true }).selectOption("dmr");
  await page.getByRole("button", { name: "Try DMR test signal" }).click();
  const now = panel.getByRole("table", { name: "Active DMR channels" });
  const recent = panel.getByRole("table", { name: "Recent DMR calls" });
  const tones = () => page.evaluate(() => window.dmrTones?.());
  await page.getByRole("button", { name: "Play audio", exact: true }).click();
  await expect.poll(tones, { timeout: 10000 }).toEqual([true, true]);
  await expect(now.locator('[data-state="playing"]')).toHaveCount(2);
  await expect(now).toContainText("TG 70001");
  await now.getByLabel("Solo slot 2").click();
  await expect.poll(tones).toEqual([false, true]);
  await now.getByLabel("Solo slot 2").click();
  await expect.poll(tones).toEqual([true, true]);
  await panel.locator(".dmr-voice").screenshot({ path: dir + "/voice.png" });
  await expect(recent).toContainText("Privacy indicated", { timeout: 12000 });
  await expect(recent).not.toContainText("Encrypted");
  await expect(recent).toContainText("Unencrypted");
  await panel.getByText(/^Talkgroups & listening/).click();
  await panel.getByLabel("Alias for talkgroup 70001").fill("Dispatch");
  await panel.getByLabel("Listen to talkgroup 70001").uncheck();
  await expect(recent).toContainText("Dispatch");
  await panel.getByText(/^Talkgroups & listening/).click();
  const markers = panel.locator(".leaflet-marker-icon");
  const table = panel.getByTestId("dmr-fleet");
  await expect(markers).toHaveCount(4, { timeout: 15000 });
  await expect(table.locator("tbody tr")).toHaveCount(4);
  await expect(table).toContainText("LRRP");
  await expect(table).toContainText("NMEA");
  await markers.first().click();
  await expect(table.locator("tr.selected")).toHaveCount(1);
  await table.getByRole("button", { name: "1001" }).click();
  await expect(panel.getByTestId("dmr-entity")).toContainText("Radio 1001");
  await recent.getByLabel("Edit alias for radio 1001").first().click();
  await page.getByLabel("Radio alias", { exact: true }).fill("Patrol");
  await page.getByRole("button", { name: "Save alias", exact: true }).click();
  await expect(panel.getByLabel("Fleet label")).toHaveValue("Patrol");
  await panel.getByLabel("Fleet label").fill("North crew");
  await panel.getByText("Save label").click();
  await expect(recent).toContainText("North crew");
  await panel.getByLabel("Filter fleet").fill("North");
  await expect(markers).toHaveCount(1);
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await panel.getByLabel("Filter fleet").clear();
  await panel.getByLabel("Show map").uncheck();
  await expect(markers).toHaveCount(0);
  await panel.getByLabel("Show map").check();
  await expect(markers).toHaveCount(4);
  await panel.getByLabel("Filter packets").fill("HDAP");
  await expect(panel.getByTestId("dmr-layers")).toContainText("checksum");
  await panel.getByLabel("Filter packets").clear();
  await page.getByRole("button", { name: "Stop test signal" }).click();
  await expect.poll(() => page.workers().length).toBe(0);
  const demo = await json("Export diagnostics", "demo.json");
  assert.equal(demo.source, "test");
  assert(demo.calls.some((c) => c.Protected && !c.bursts));
  assert(demo.calls.some((c) => c.Target === 70001 && c.bursts > 65));
  assert(demo.events.every((e) => !("Audio" in e)));
  assert(demo.privacy > 0);
  assert.equal(demo.protected, 0);
  assert.equal(demo.unsupported, 0);
  assert.equal(
    new Set(demo.events.flatMap((e) => (e.App ? [e.App.Protocol] : []))).size,
    6,
  );
  assert.equal(new Set(demo.observations.map((v) => v.id)).size, 4);
  assert(demo.observations.length > 4);
  // The Leaflet overlay canvas contains the grid and trails. With reception
  // stopped the map stays fixed while only the trail layer is toggled.
  const overlay = panel.locator(".leaflet-overlay-pane canvas").first();
  const pixels = () => overlay.evaluate((node) => node.toDataURL());
  const before = await pixels();
  await panel.getByLabel("Trails", { exact: true }).uncheck();
  await expect.poll(pixels).not.toBe(before);
  await panel.getByLabel("Trails", { exact: true }).check();
  await expect(markers).toHaveCount(4);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1120 });
    await panel.screenshot({ path: dir + "/panel-" + width + ".png" });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "DMR overflow " + width,
    );
  }
  await page.setViewportSize({ width: 1440, height: 1120 });
  await panel.locator(".ais-replay summary").click();
  const epoch = "2026-12-01T12:34:06.123456Z";
  const test = await page.evaluate(async (epoch) => {
    const { DmrSignal } = await import("/src/dmr/fixtures.ts");
    const { dmrPlugin } = await import("/src/dsp/dmr-plugin.ts");
    const { defaults } = await import("/src/model.ts");
    const { captureMetadata } = await import("/src/recording/model.ts");
    const settings = {
      ...defaults,
      center: 438400000,
      channel: 438500000,
      decoder: "dmr",
      bandwidth: 12500,
    };
    const iq = new DmrSignal(false).process(settings.center, 2400000 * 7.2);
    const filename = "demo.cu8";
    const file = new File([iq], filename);
    const meta = captureMetadata(
      { filename, source: "test", settings, startedAt: epoch },
      iq.byteLength,
      "test",
    );
    function choose(name, file) {
      const input = document.querySelector(
        'input[aria-label="DMR ' + name + '"]',
      );
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    window.chooseVoice = async () => {
      const voice = new DmrSignal().process(settings.center, 2400000 * 5.76);
      const name = "voice.cu8";
      const meta = captureMetadata(
        { filename: name, source: "test", settings, startedAt: epoch },
        voice.byteLength,
        "test",
      );
      choose("IQ recording", new File([voice], name));
      await new Promise((r) => requestAnimationFrame(r));
      choose("replay metadata", new File([meta], "voice.sigmf-meta"));
    };
    choose("IQ recording", file);
    await new Promise((r) => requestAnimationFrame(r));
    choose("replay metadata", new File([meta], "demo.sigmf-meta"));
    const batches = [];
    for (const sizes of [[65536], [3, 7003, 16375, 44850, 58631]]) {
      const decoder = await dmrPlugin(settings, {
        format: "cu8",
        sampleRate: 2400000,
        referenceTime: epoch,
        replay: { fast: true },
      });
      for (let at = 0, k = 0; at < iq.length / 2; k++) {
        const size = sizes[k % sizes.length];
        decoder.process(iq.subarray(2 * at, 2 * (at + size)), at);
        at += size;
      }
      const b = decoder.finish()[0].batch;
      decoder.dispose();
      batches.push({
        events: b.events,
        observations: b.observations,
        processingMs: b.processingMs,
      });
    }
    return batches;
  }, epoch);
  assert.deepEqual(test[0].observations, test[1].observations);
  assert.deepEqual(test[0].events, test[1].events);
  await panel.getByLabel("Process as fast as possible").check();
  const replay = async () => {
    const started = page.waitForEvent("worker");
    await panel.getByRole("button", { name: "Replay DMR IQ" }).click();
    await started;
    await expect(panel.locator(".ais-replay")).toContainText(
      "Replay complete",
      { timeout: 20000 },
    );
    await expect.poll(() => page.workers().length).toBe(0);
  };
  await replay();
  const b = await json("Export diagnostics", "replay.json");
  assert.equal(b.source, "replay");
  assert.equal(b.referenceTime, epoch);
  assert.deepEqual(
    b.observations,
    JSON.parse(JSON.stringify(test[0].observations)),
  );
  assert(
    b.observations.every((v) => v.receivedUTC.startsWith("2026-12-01T12:34:")),
  );
  assert.equal(b.frequency, 438500000);
  assert.equal(b.seconds, 7.2);
  assert.equal(b.bursts, 240);
  assert.equal(b.packets, 48);
  assert.equal(b.observations.length, 32);
  assert.equal(b.rejected, 0);
  assert(b.events.every((e) => e.At >= 0 && e.At <= b.seconds));
  assert.equal(new Set(b.observations.map((v) => v.slot)).size, 2);
  const features = (await json("Export fleet GeoJSON", "fleet.geojson"))
    .features;
  assert.equal(features.length, b.observations.length);
  assert(features.some((f) => f.properties.label === "North crew"));
  const path = await save("Export IP PCAP", "verified.pcap");
  const tcp = spawnSync("tcpdump", ["-nn", "-tt", "-r", path], {
    encoding: "utf8",
  });
  if (!tcp.error || tcp.error.code !== "ENOENT") {
    assert.equal(tcp.status, 0, tcp.stderr);
    assert.match(tcp.stdout, /12\.0\.3\.233\.4001 > 12\.0\.0\.99\.4001: UDP/);
    assert.equal(
      tcp.stdout.trim().split("\n").length,
      b.events.filter((e) => e.ipBytes).length,
    );
    console.log("tcpdump", tcp.stdout.split("\n")[0]);
  } else console.log("tcpdump unavailable, skipping independent PCAP read");
  console.log({
    RF: b.seconds,
    processingMs: b.processingMs,
    irregularMs: test[1].processingMs,
    packets: b.packets,
    fixes: b.observations.length,
  });
  await panel.getByText(/^Decoder settings/).click();
  await panel.getByLabel("Identify applications").uncheck();
  await panel.getByText("Apply DMR settings").click();
  await expect(panel).toContainText("classification off");
  await replay();
  const noApps = await json("Export diagnostics", "no-apps.json");
  assert(noApps.packets > 0);
  assert(noApps.events.every((e) => !e.App));
  assert.equal(noApps.observations.length, 0);
  await page.evaluate(() => window.chooseVoice());
  await replay();
  const scan = await json("Export diagnostics", "scan.json");
  assert.equal(scan.seconds, 5.76);
  assert(scan.fast && scan.calls.every((c) => c.End));
  assert.equal(scan.calls.length, 4);
  const held = scan.calls.find((c) => c.Suppression === "privacy");
  assert.equal(held.Reason, "Service Options privacy bit");
  assert.equal(held.bursts, 0);
  const privacy = scan.events.filter((e) => e.State === "privacy");
  assert.equal(privacy.length, scan.privacy);
  assert(
    privacy.some((e) => e.Voice?.ID === held.ID && e.Reason === held.Reason),
  );
  assert(scan.events.every((e) => !("Audio" in e)));
  const filter = panel.getByLabel("Filter packets");
  const layers = panel.getByTestId("dmr-layers");
  await filter.fill("Service Options privacy bit");
  await expect(layers).toContainText("Privacy indicated");
  await expect(layers).toContainText("Radio 1002 → TG 91");
  await expect(layers).toContainText(held.Reason);
  await panel.getByLabel("Include RF bursts").check();
  await filter.fill("Unencrypted");
  await expect(layers).toContainText("Unencrypted");
  await filter.clear();
  await panel.getByLabel("Include RF bursts").uncheck();
  await panel.getByLabel("Process as fast as possible").uncheck();
  await panel.getByRole("button", { name: "Replay DMR IQ" }).click();
  const play = page.getByRole("button", { name: "Play audio", exact: true });
  await play.click();
  await expect.poll(tones).toEqual([false, true]); // TG 70001 remains disabled.
  await expect(now).toContainText("Muted");
  await expect(now).toContainText("Dispatch");
  await expect(recent).toContainText("12:34:06Z");
  await expect(panel.locator(".ais-replay")).toContainText("Replay complete", {
    timeout: 12000,
  });
  await expect(play).toBeDisabled();
  const paced = await json("Export diagnostics", "paced.json");
  assert.deepEqual(paced.calls, scan.calls);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

import assert from "node:assert/strict";
import {chromium, expect} from "@playwright/test";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {speechModels} from "../src/transcription/models.ts";
import {createServer} from "node:http";
import {createReadStream} from "node:fs";

// Run fetch-whisper-models.mjs first. Weights are real, integrity-checked files;
// routes replace only their transport, never the provider or WASM inference.
const root = process.env.APP_URL || "http://127.0.0.1:5176";
const testedModels = (
  process.env.SPEECH_MODELS || "tiny.en-q5_1,base.en-q5_1,base.en"
).split(",");
await mkdir("artifacts/transcription", {recursive: true});
// Stream large weights over HTTP instead of encoding them into CDP messages.
const weights = createServer((req, res) => {
  const id = req.url.slice(1).replace(/\.bin$/, "");
  const model = speechModels.find((m) => m.id === id);
  if (!model) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    "Content-Type": "application/octet-stream",
    "Content-Length": model.bytes,
    "Access-Control-Allow-Origin": "*"
  });
  createReadStream(`artifacts/whisper/models/${id}.bin`)
    .on("error", () => res.destroy())
    .pipe(res);
});
await new Promise((resolve) => weights.listen(0, "127.0.0.1", resolve));
const weightUrl = `http://127.0.0.1:${weights.address().port}`;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"]
});
const context = await browser.newContext({
  viewport: {width: 1440, height: 1100},
  serviceWorkers: "block"
});
await context.route("**/test-speech.wav", (r) =>
  r.fulfill({
    path: "fixtures/transcription/jfk.wav",
    contentType: "audio/wav"
  })
);
await context.route("**/audio-worklet.js", async (route) => {
  const response = await route.fetch();
  const body = await response.text();
  const needle = "if (!this.playing || this.count < Math.ceil(step) + 1) {";
  assert(body.includes(needle));
  await route.fulfill({
    response,
    body: body.replace(
      needle,
      needle +
        '\n if (this.playing && this.count < Math.ceil(step) + 1) this.port.postMessage({type:"test-underrun"});'
    )
  });
});
await context.route("**/test-model/**", (r) =>
  r.fulfill({
    status: 302,
    headers: {location: `${weightUrl}/${r.request().url().split("/").pop()}`}
  })
);
await context.route("https://huggingface.co/**", (r) => {
  const model = speechModels.find((m) => m.url === r.request().url());
  return model
    ? r.fulfill({
        status: 302,
        headers: {
          location: `${weightUrl}/${model.id}.bin`,
          "access-control-allow-origin": "*"
        }
      })
    : r.abort();
});
const results = {models: [], benchmarks: [], errors: []};
try {
  const page = await context.newPage();
  page.on("pageerror", (e) => results.errors.push(e.message));
  await page.goto(root);
  await page.evaluate(async (ids) => {
    const {ModelStore} = await import("/src/transcription/model-store.ts");
    const store = new ModelStore();
    for (const id of new Set([...ids, "tiny.en-q5_1", "silero-v6.2.0"])) {
      await store.import(
        id,
        await (await fetch(`/test-model/${id}.bin`)).arrayBuffer()
      );
    }
  }, testedModels);
  console.log("Model caches populated");
  for (const model of testedModels) {
    console.log("Testing", model);
    const result = await page.evaluate(async (model) => {
      const {WhisperWasmProvider} =
        await import("/src/transcription/provider.ts");
      const {transcriptionDefaults} =
        await import("/src/transcription/config.ts");
      const {inspectAudioWav, monoAudio} = await import("/src/same/wav.ts");
      const wav = await (await fetch("/test-speech.wav")).blob();
      const format = await inspectAudioWav(wav);
      const audio = monoAudio(
        await wav
          .slice(format.offset, format.offset + format.length)
          .arrayBuffer(),
        format
      );
      const provider = new WhisperWasmProvider();
      const runtime = await provider.initialize({
        ...transcriptionDefaults,
        model,
        threads: 2,
        vad: true
      });
      const tx = {
        id: "speech",
        receiver: {
          id: "recording",
          label: "JFK speech fixture",
          frequencyHz: 0,
          modulation: "PCM",
          source: "file"
        },
        startedAt: 0,
        endedAt: audio.length / 16,
        durationMs: audio.length / 16,
        audioStartedAt: 0,
        chunk: 0,
        overlapMs: 0,
        prompt: ""
      };
      const started = performance.now();
      const result = await provider.transcribe({...tx, audio: audio.slice()});
      const inferenceMs = performance.now() - started;
      const silent = await provider.transcribe({
        ...tx,
        id: "silence",
        audio: new Float32Array(16000)
      });
      const noisy = await provider.transcribe({
        ...tx,
        id: "static",
        audio: Float32Array.from(
          {length: 16000},
          (_, i) => 0.15 * Math.sin(i * i * 1.479)
        )
      });
      let weak;
      if (model === "tiny.en-q5_1") {
        weak = await provider.transcribe({
          ...tx,
          id: "weak-speech",
          audio: Float32Array.from(
            audio,
            (v, i) => v * 0.05 + 0.002 * Math.sin(i * i * 1.479)
          )
        });
      }
      // Active cancellation must release its worker, then permit a fresh model.
      const abort = new AbortController();
      const pending = provider.transcribe(
        {...tx, id: "cancel", audio: audio.slice()},
        abort.signal
      );
      abort.abort();
      let cancelled = false;
      try {
        await pending;
      } catch {
        cancelled = true;
      }
      await provider.dispose();
      return {
        model,
        runtime,
        result,
        inferenceMs,
        audioMs: audio.length / 16,
        rtf: inferenceMs / (audio.length / 16),
        silent,
        noisy,
        weak,
        cancelled
      };
    }, model);
    assert.equal(result.runtime.engine, "simd-threads");
    assert(result.result.text.toLowerCase().includes("country"));
    assert(result.result.averageLogProbability < 0);
    assert(result.silent.filteredByVad);
    assert(result.noisy.filteredByVad);
    assert(result.cancelled);
    if (result.weak) {
      assert(!result.weak.filteredByVad);
      assert(result.weak.text.length > 0);
    }
    results.models.push(result);
    await writeFile(
      "artifacts/transcription/browser-results.json",
      JSON.stringify(results, null, 2)
    );
    console.log(
      "Real speech:",
      model,
      result.inferenceMs.toFixed(1),
      "ms, RTF",
      result.rtf.toFixed(3)
    );
  }
  // Offline reuse and the genuinely non-shared-memory build.
  await context.setOffline(true);
  results.offline = await page.evaluate(async () => {
    const {ModelStore} = await import("/src/transcription/model-store.ts");
    const store = new ModelStore();
    await store.ensure("tiny.en-q5_1", () => {});
    return {bytes: (await store.load("tiny.en-q5_1")).byteLength};
  });
  assert.equal(results.offline.bytes, 32166155);
  await context.setOffline(false);
  const fallback = await context.newPage();
  await fallback.route(root + "/", async (route) => {
    const response = await route.fetch();
    const headers = response.headers();
    delete headers["cross-origin-opener-policy"];
    delete headers["cross-origin-embedder-policy"];
    await route.fulfill({response, headers});
  });
  await fallback.goto(root);
  results.fallback = await fallback.evaluate(async () => {
    const {WhisperWasmProvider} =
      await import("/src/transcription/provider.ts");
    const {transcriptionDefaults} =
      await import("/src/transcription/config.ts");
    const {inspectAudioWav, monoAudio} = await import("/src/same/wav.ts");
    const wav = await (await fetch("/test-speech.wav")).blob();
    const f = await inspectAudioWav(wav);
    const audio = monoAudio(
      await wav.slice(f.offset, f.offset + f.length).arrayBuffer(),
      f
    );
    const p = new WhisperWasmProvider();
    const runtime = await p.initialize({
      ...transcriptionDefaults,
      model: "tiny.en-q5_1",
      threads: 4
    });
    const result = await p.transcribe({
      id: "fallback",
      receiver: {
        id: "fallback",
        label: "JFK",
        frequencyHz: 0,
        modulation: "PCM",
        source: "file"
      },
      startedAt: 0,
      endedAt: audio.length / 16,
      durationMs: audio.length / 16,
      audioStartedAt: 0,
      audio,
      chunk: 0,
      overlapMs: 0,
      prompt: ""
    });
    await p.dispose();
    return {isolated: crossOriginIsolated, runtime, text: result.text};
  });
  assert.equal(results.fallback.isolated, false);
  assert.equal(results.fallback.runtime.engine, "simd-single");
  assert(results.fallback.text.toLowerCase().includes("country"));
  await fallback.close();
  if (process.env.SPEECH_BENCHMARK === "1") {
    for (const model of ["tiny.en-q5_1", "base.en-q5_1"]) {
      for (const threads of [1, 2]) {
        const rows = await page.evaluate(
          async ({model, threads}) => {
            const {WhisperWasmProvider} =
              await import("/src/transcription/provider.ts");
            const {transcriptionDefaults} =
              await import("/src/transcription/config.ts");
            const {inspectAudioWav, monoAudio} =
              await import("/src/same/wav.ts");
            const wav = await (await fetch("/test-speech.wav")).blob();
            const f = await inspectAudioWav(wav);
            const speech = monoAudio(
              await wav.slice(f.offset, f.offset + f.length).arrayBuffer(),
              f
            );
            const p = new WhisperWasmProvider();
            const runtime = await p.initialize({
              ...transcriptionDefaults,
              model,
              threads
            });
            const rows = [];
            for (const seconds of [1, 3, 5, 10, 15, 30]) {
              const audio = Float32Array.from(
                {length: seconds * 16000},
                (_, i) => speech[i % speech.length]
              );
              const started = performance.now();
              const r = await p.transcribe({
                id: `bench-${seconds}`,
                receiver: {
                  id: "benchmark",
                  label: "JFK repeated as needed",
                  frequencyHz: 0,
                  modulation: "PCM",
                  source: "file"
                },
                startedAt: 0,
                endedAt: seconds * 1000,
                durationMs: seconds * 1000,
                audioStartedAt: 0,
                audio,
                chunk: 0,
                overlapMs: 0,
                prompt: ""
              });
              const inferenceMs = performance.now() - started;
              rows.push({
                model,
                threads,
                engine: runtime.engine,
                seconds,
                inferenceMs,
                rtf: inferenceMs / (seconds * 1000),
                memoryBytes: r.memoryBytes,
                text: r.text
              });
            }
            await p.dispose();
            return rows;
          },
          {model, threads}
        );
        results.benchmarks.push(...rows);
        await writeFile(
          "artifacts/transcription/browser-results.json",
          JSON.stringify(results, null, 2)
        );
        console.log(
          "Benchmark:",
          model,
          threads,
          "threads",
          rows.map((r) => `${r.seconds}s:${r.rtf.toFixed(2)}`).join(" ")
        );
      }
    }
  }
  // Cache rejects corruption without overwriting a valid model. History is a
  // separate DB, persists text across services, expires, and can be deleted.
  results.storage = await page.evaluate(async () => {
    const {ModelStore} = await import("/src/transcription/model-store.ts");
    const {TranscriptHistory} = await import("/src/transcription/history.ts");
    const {transcriptionDefaults} =
      await import("/src/transcription/config.ts");
    const store = new ModelStore();
    const bytes = await store.load("tiny.en-q5_1");
    new Uint8Array(bytes)[123] ^= 1;
    let corruption = false;
    try {
      await store.import("tiny.en-q5_1", bytes);
    } catch {
      corruption = true;
    }
    const original = await store.load("tiny.en-q5_1");
    const config = {...transcriptionDefaults, persist: true};
    const history = new TranscriptHistory();
    await history.clear();
    await history.save(
      {
        id: "stored",
        receiver: {
          id: "file",
          label: "fixture",
          frequencyHz: 0,
          modulation: "PCM",
          source: "file"
        },
        startedAt: 0,
        endedAt: 1000,
        durationMs: 1000,
        text: "Local text only",
        language: "en",
        model: "tiny.en-q5_1",
        provider: "whisper.cpp",
        status: "completed",
        inferenceDurationMs: 1,
        queueDurationMs: 0,
        chunks: 1,
        segments: []
      },
      config
    );
    const restored = await new TranscriptHistory().load(config);
    await history.clear();
    const empty = await history.load(config);
    await store.remove("base.en");
    const removed = !(await store.list()).some((r) => r.id === "base.en");
    return {
      corruption,
      originalSize: original.byteLength,
      restored,
      empty,
      removed
    };
  });
  assert(results.storage.corruption);
  assert.equal(results.storage.restored[0].text, "Local text only");
  assert.deepEqual(results.storage.empty, []);
  assert(results.storage.removed);
  await page.close();

  // Actual radio chain: human speech -> synthesized 2.4 MSPS FM IQ -> native
  // NFM -> raw 24 kHz tap -> preparation worker -> Whisper -> application UI.
  const wav = await readFile("fixtures/transcription/jfk.wav");
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let dataAt = 12;
  let length = 0;
  while (dataAt + 8 < wav.length) {
    const size = view.getUint32(dataAt + 4, true);
    if (wav.toString("ascii", dataAt, dataAt + 4) === "data") {
      length = size;
      dataAt += 8;
      break;
    }
    dataAt += 8 + size + (size % 2);
  }
  const speech = Float32Array.from(
    {length: length / 2},
    (_, i) => view.getInt16(dataAt + i * 2, true) / 32768
  );
  const fs = 2400000;
  const seconds = Math.ceil(speech.length / 16000) + 8;
  const iq = Buffer.alloc(fs * seconds * 2);
  let phase = 0;
  for (let n = 0; n < fs * seconds; n++) {
    const t = n / fs;
    const first = t >= 1 && t < 4;
    const second = t >= 6 && t < 6 + speech.length / 16000;
    const position = (t - (first ? 1 : 6)) * 16000;
    const at = Math.max(0, Math.floor(position));
    const fraction = position - at;
    const value =
      first || second
        ? (speech.at(at) || 0) * (1 - fraction) +
          (speech[at + 1] || 0) * fraction
        : 0;
    phase += (2 * Math.PI * (25000 + 2500 * value)) / fs;
    if (phase > Math.PI * 2) {
      phase -= Math.PI * 2;
    }
    const amplitude = first || second ? 0.35 : 0.0001;
    iq[n * 2] = 128 + Math.round(126 * amplitude * Math.cos(phase));
    iq[n * 2 + 1] = 128 + Math.round(126 * amplitude * Math.sin(phase));
  }
  await writeFile("artifacts/transcription/speech-nfm.cu8", iq);
  const radio = await context.newPage();
  radio.on("pageerror", (e) => results.errors.push(e.message));
  await radio.addInitScript(() => {
    localStorage.setItem(
      "spectrum-settings",
      JSON.stringify({
        decoder: "nfm",
        center: 462400000,
        channel: 462425000,
        bandwidth: 12500,
        squelch: -55
      })
    );
    localStorage.setItem(
      "spectrum-transcription-v1",
      JSON.stringify({model: "tiny.en-q5_1", threads: 2, vad: true})
    );
    const Native = window.Worker;
    window.__speechProbe = {
      frames: 0,
      spectra: 0,
      inferenceFrames: 0,
      inferenceSpectra: 0,
      active: false,
      audioDuringInference: 0,
      playbackDuringInference: 0,
      underrunsDuringInference: 0,
      waterfallDrawsDuringInference: 0,
      receiving: false,
      activeFrameMs: 0,
      idleFrameMs: 0,
      lastFrameAt: 0,
      requests: []
    };
    const canvas = CanvasRenderingContext2D.prototype;
    // oxlint-disable-next-line typescript/unbound-method -- The proxy forwards the original canvas receiver via Reflect.apply.
    canvas.drawImage = new Proxy(canvas.drawImage, {
      apply(draw, context, args) {
        if (
          window.__speechProbe.active &&
          context.canvas.classList.contains("spectrum-canvas")
        ) {
          window.__speechProbe.waterfallDrawsDuringInference++;
        }
        return Reflect.apply(draw, context, args);
      }
    });
    window.Worker = class extends Native {
      constructor(...args) {
        super(...args);
        this.isCapture = String(args[0]).includes("capture.worker");
        this.addEventListener("message", ({data}) => {
          const s = window.__speechProbe;
          if (data.type === "processed") {
            s.receiving = true;
            const now = performance.now();
            if (s.lastFrameAt) {
              if (s.active) {
                s.activeFrameMs += now - s.lastFrameAt;
              } else {
                s.idleFrameMs += now - s.lastFrameAt;
              }
            }
            s.lastFrameAt = now;
            s.frames++;
            if (data.spectrum) {
              s.spectra++;
            }
            if (s.active) {
              s.inferenceFrames++;
              if (data.spectrum) {
                s.inferenceSpectra++;
              }
              for (const e of data.events) {
                if (e.type === "audio") {
                  s.audioDuringInference = Math.max(
                    s.audioDuringInference,
                    Math.sqrt(
                      e.samples.reduce((n, v) => n + v * v, 0) /
                        e.samples.length
                    )
                  );
                }
              }
            }
          }
          if (data.result?.segments) {
            s.active = false;
          }
        });
      }
      postMessage(message, ...args) {
        if (message.type === "transcribe") {
          window.__speechProbe.active = true;
        }
        super.postMessage(message, ...args);
      }
      terminate() {
        if (this.isCapture) {
          window.__speechProbe.receiving = false;
        }
        super.terminate();
      }
    };
    const Node = window.AudioWorkletNode;
    window.AudioWorkletNode = class extends Node {
      constructor(...args) {
        super(...args);
        this.port.addEventListener("message", ({data}) => {
          const s = window.__speechProbe;
          if (data.type === "test-underrun" && s.active && s.receiving) {
            s.underrunsDuringInference++;
          }
        });
        this.port.start();
      }
    };
    setInterval(() => {
      const a = window.__speechAudio;
      const s = window.__speechProbe;
      if (a && s.active) {
        const x = new Float32Array(2048);
        a.analyser.getFloatTimeDomainData(x);
        s.playbackDuringInference = Math.max(
          s.playbackDuringInference,
          Math.sqrt(x.reduce((n, v) => n + v * v, 0) / x.length)
        );
      }
    }, 25);
    const Original = window.AudioContext;
    window.AudioContext = class extends Original {
      createGain() {
        const gain = super.createGain();
        const analyser = this.createAnalyser();
        analyser.fftSize = 2048;
        gain.connect(analyser);
        window.__speechAudio = {analyser, context: this};
        return gain;
      }
    };
  });
  await radio.goto(root);
  const panel = radio.getByRole("region", {
    name: "Local transcription",
    exact: true
  });
  await panel
    .getByRole("button", {name: "Local transcription", exact: true})
    .click();
  await panel.getByLabel("Enable local transcription").check();
  await expect(panel.getByTestId("speech-phase")).toHaveText("ready", {
    timeout: 30000
  });
  await radio.getByRole("button", {name: "EAS / SAME", exact: true}).click();
  await radio
    .getByText("Recorded audio, IQ replay & generated test", {exact: true})
    .click();
  await radio
    .getByLabel("SAME IQ recording", {exact: true})
    .setInputFiles("artifacts/transcription/speech-nfm.cu8");
  await radio
    .getByRole("button", {name: "Replay IQ through NFM + SAME", exact: true})
    .click();
  await expect(
    panel.getByTestId("transcript-row").filter({hasText: "completed"}).first()
  ).toContainText(/fellow America/i, {timeout: 60000});
  await expect(
    radio.getByRole("button", {name: "Play audio", exact: true})
  ).toBeVisible(); // muted throughout first inference
  await radio.getByRole("button", {name: "Play audio", exact: true}).click();
  await expect
    .poll(
      () =>
        radio.evaluate(() => {
          const a = window.__speechAudio;
          if (!a) {
            return 0;
          }
          const x = new Float32Array(2048);
          a.analyser.getFloatTimeDomainData(x);
          return Math.sqrt(x.reduce((n, v) => n + v * v, 0) / x.length);
        }),
      {timeout: 10000}
    )
    .toBeGreaterThan(0.005);
  await panel
    .getByText("Performance & local WAV benchmark", {exact: true})
    .click();
  await panel.getByLabel("Speech benchmark duration").selectOption("3");
  await panel
    .getByLabel("Benchmark speech WAV")
    .setInputFiles("fixtures/transcription/jfk.wav");
  await expect(
    panel.getByTestId("transcript-row").filter({hasText: "completed"})
  ).toHaveCount(3, {timeout: 60000});
  await expect(
    panel.getByTestId("transcript-row").filter({hasText: "NFM"}).first()
  ).toContainText(/country/i);
  results.radio = await radio.evaluate(() => window.__speechProbe);
  assert(results.radio.inferenceFrames > 20);
  assert(results.radio.inferenceSpectra > 2);
  assert(results.radio.audioDuringInference > 0.005);
  assert(results.radio.playbackDuringInference > 0.005);
  assert.equal(results.radio.underrunsDuringInference, 0);
  assert(
    results.radio.waterfallDrawsDuringInference > 20,
    "Waterfall stopped rendering during inference"
  );
  const activeFps =
    results.radio.inferenceSpectra / (results.radio.activeFrameMs / 1000);
  const idleFps =
    (results.radio.spectra - results.radio.inferenceSpectra) /
    (results.radio.idleFrameMs / 1000);
  results.radio.spectrumFps = {active: activeFps, idle: idleFps};
  assert(
    activeFps >= idleFps * 0.85,
    "Waterfall updates materially degraded during inference"
  );
  assert(results.radio.frames > 400);
  assert(results.radio.spectra > 50);
  const exported = radio.waitForEvent("download");
  await panel.getByRole("button", {name: "Export transcripts JSON"}).click();
  await (await exported).saveAs("artifacts/transcription/transcripts.json");
  const exportRows = JSON.parse(
    await readFile("artifacts/transcription/transcripts.json", "utf8")
  ).transcripts;
  assert(exportRows.every((r) => !("audio" in r) && !("samples" in r)));
  const history = panel.getByLabel("Transcript history", {exact: true});
  const timestamps = () =>
    history
      .locator("time")
      .evaluateAll((times) => times.map((t) => Date.parse(t.dateTime)));
  // RF sample times can include fractions of a millisecond beyond ISO dates.
  const timestamp = (row) => Math.trunc(row.startedAt);
  const chronological = exportRows.map(timestamp);
  assert.deepEqual(
    chronological,
    chronological.toSorted((a, b) => a - b)
  );
  assert.deepEqual(await timestamps(), chronological.toReversed());
  const latest = history.getByTestId("transcript-row").first();
  const details = latest.locator(".transcript-details");
  await expect(details).toBeHidden();
  await expect(latest.locator(".transcript-text")).toBeVisible();
  await latest.locator("summary").press("Enter");
  await expect(details).toBeVisible();
  await latest.locator("summary").press("Space");
  await expect(details).toBeHidden();
  await panel.getByLabel("Search transcripts").fill("NFM");
  assert.deepEqual(
    await timestamps(),
    exportRows
      .filter((r) => r.receiver.modulation === "NFM")
      .map(timestamp)
      .reverse()
  );
  await panel.getByLabel("Search transcripts").fill("no-such-text");
  await expect(panel.getByTestId("transcript-row")).toHaveCount(0);
  await panel.getByLabel("Search transcripts").fill("");
  await history.evaluate((el) => {
    el.style.height = "90px";
  });
  await expect(panel.getByLabel("Follow latest")).toBeChecked();
  await expect.poll(() => history.evaluate((el) => el.scrollTop)).toBe(0);
  await history.hover();
  await radio.mouse.wheel(0, 500);
  await expect(panel.getByLabel("Follow latest")).not.toBeChecked();
  await panel.getByLabel("Follow latest").check();
  await expect.poll(() => history.evaluate((el) => el.scrollTop)).toBe(0);
  await history.evaluate((el) => {
    el.style.height = "";
  });
  // Generated NXDN tones verify attribution and call boundaries. VAD may
  // filter the tones, so do not expect a particular phrase or transcription.
  await radio.getByLabel("Decoder", {exact: true}).selectOption("nxdn");
  await radio.getByRole("button", {name: "Try NXDN test signal"}).click();
  await expect(
    radio.getByRole("button", {name: "Play audio", exact: true})
  ).toBeEnabled();
  const nxRows = panel
    .getByTestId("transcript-row")
    .filter({hasText: "NXDN48"});
  for (const id of [1001, 1002]) {
    await expect(nxRows.filter({hasText: "Radio " + id}).first()).toContainText(
      "Talkgroup 42 · RAN 12",
      {timeout: 15000}
    );
  }
  await expect(radio.getByLabel("Recent NXDN calls")).toContainText(
    "Privacy indicated",
    {timeout: 8000}
  );
  await radio.getByRole("button", {name: "Stop test signal"}).click();
  await expect(nxRows.filter({hasText: "Radio 1003"})).toHaveCount(0);
  await panel.getByLabel("Enable local transcription").uncheck();
  for (const width of [1440, 768, 581, 580, 390, 320]) {
    await radio.setViewportSize({width, height: 1100});
    await expect
      .poll(() =>
        history
          .locator("article, summary")
          .evaluateAll((elements) =>
            elements.every((el) => el.scrollWidth <= el.clientWidth)
          )
      )
      .toBe(true);
    await expect
      .poll(() =>
        radio.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
      )
      .toBe(true);
    await radio.screenshot({
      path: `artifacts/transcription/ui-${width}.png`,
      fullPage: true
    });
  }
  await radio.close();
  assert.deepEqual(results.errors, []);
  await writeFile(
    "artifacts/transcription/browser-results.json",
    JSON.stringify(results, null, 2)
  );
  console.log("Transcription browser checks passed", {
    radio: results.radio,
    fallback: results.fallback.runtime.engine
  });
} catch (error) {
  await writeFile(
    "artifacts/transcription/browser-results.json",
    JSON.stringify(results, null, 2)
  );
  for (const p of context.pages()) {
    await p
      .screenshot({
        path: "artifacts/transcription/failure.png",
        fullPage: true
      })
      .catch(() => {});
    await writeFile(
      "artifacts/transcription/failure.html",
      await p.content().catch(() => "")
    );
  }
  console.error("Transcription check failed:", error);
  throw error;
} finally {
  await context.close().catch(() => {});
  await browser.close().catch(() => {});
  weights.close();
}

import assert from "node:assert/strict";
import {chromium, expect} from "@playwright/test";
const hardware = process.env.GPU_HARDWARE === "1";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: !hardware,
  args: process.env.GPU_FLAGS?.split(" ").filter(Boolean)
});
try {
  const page = await browser.newPage({
    serviceWorkers: "block",
    viewport: {width: 1440, height: 1050}
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(msg.text());
    }
  });
  if (!hardware) {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "gpu", {value: undefined})
    );
  }
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  if (hardware) {
    if (process.env.GPU_SPEECH === "1") {
      const speech = await page.evaluate(async (mode) => {
        const {WhisperWasmProvider} =
          await import("/src/transcription/provider.ts");
        const {transcriptionDefaults} =
          await import("/src/transcription/config.ts");
        const {drainReports} = await import("/scripts/gpu-runtime.mjs");
        const {inspectAudioWav, monoAudio} = await import("/src/same/wav.ts");
        const wav = await (
          await fetch("/fixtures/transcription/jfk.wav")
        ).blob();
        const format = await inspectAudioWav(wav);
        const audio = monoAudio(
          await wav
            .slice(format.offset, format.offset + format.length)
            .arrayBuffer(),
          format
        );
        const provider = new WhisperWasmProvider(
          {
            ensure: async () => {},
            load: async (name) =>
              (
                await fetch("/artifacts/whisper/models/" + name + ".bin")
              ).arrayBuffer()
          },
          () => {},
          () => mode
        );
        const runtime = await provider.initialize({
          ...transcriptionDefaults,
          model: "tiny.en-q5_1",
          threads: 2
        });
        const initial = runtime.engine;
        const result = await provider.transcribe({
          audio: audio.slice(),
          prompt: ""
        });
        let retry;
        if (mode === "gpu") {
          provider.worker.dispatchEvent(
            new ErrorEvent("error", {message: "lost GPU worker"})
          );
          retry = await provider.transcribe({
            audio: audio.slice(),
            prompt: ""
          });
        }
        await provider.dispose();
        return {
          initial,
          runtime,
          first: result.text,
          retry: retry?.text,
          decision: drainReports()
        };
      }, "gpu");
      assert.equal(speech.initial, "webgpu");
      assert.match(speech.first, /country/i);
      assert.match(speech.retry, /country/i);
      assert.match(speech.runtime.engine, /simd/);
      console.log("Whisper WebGPU and worker-loss CPU retry passed");
    }
    await page.evaluate(async () => {
      const {hardware} = await import("/scripts/gpu-runtime.mjs");
      const {imagePreview} = await import("/src/gpu/goes.ts");
      const preview = await imagePreview(await hardware("gpu", "test"));
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 419;
      const ctx = canvas.getContext("2d");
      const rows = new Map();
      const width = 5425;
      for (let i = 0; i < 950; i += 2) {
        rows.set(
          i,
          Uint8Array.from({length: width}, (_, x) => (x + i) % 256)
        );
      }
      preview.draw(ctx, {rows, width}, 3, 925);
      const pixels = ctx.getImageData(0, 0, 1200, 419).data;
      for (let y = 0; y < 419; y++) {
        const row = rows.get(3 + Math.floor((y * 925) / 419));
        for (let x = 0; x < 1200; x++) {
          const at = (y * 1200 + x) * 4;
          if (
            pixels[at + 3] !== (row ? 255 : 0) ||
            pixels.at(at) !== (row?.[Math.floor((x * width) / 1200)] ?? 0)
          ) {
            throw Error("GOES preview pixel mismatch");
          }
        }
      }
      preview.dispose();
    });
    const acquisitions = await page.evaluate(async () => {
      const {loadGpsWasm} = await import("/src/dsp/gps-wasm.ts");
      const {
        module: {GpsSearch, GpsReceiver, GpsTestSource}
      } = await loadGpsWasm();
      const {hardware} = await import("/scripts/gpu-runtime.mjs");
      const {gpsKernel} = await import("/src/gpu/gps.ts");
      const {gpsDefaults, l2Defaults, gpsFrequency} =
        await import("/src/gps/model.ts");
      const hw = await hardware("gpu", "test");
      let summary = [];
      for (const cfg of [
        gpsDefaults,
        l2Defaults,
        {...l2Defaults, noncoherent: 2, dopplerStepHz: 12.5},
        {...gpsDefaults, coherentMs: 2, dopplerStepHz: 250}
      ]) {
        const config = {...cfg, prns: [1], dopplerMaxHz: 1500};
        const json = JSON.stringify(config);
        const fs = 2400000;
        const rx = new GpsReceiver(json, fs, 0, 0);
        const gen = new GpsTestSource();
        let end = 0;
        for (let k = 0; k < 4; k++) {
          end += rx.process(gen.process(gpsFrequency(config), 65536), end);
        }
        const iq = rx.search_window();
        const kernel = await gpsKernel(hw, fs, config);
        const count =
          1 + Math.floor((2 * config.dopplerMaxHz) / config.dopplerStepHz);
        const results = [];
        for (const mode of ["cpu", "gpu", "fallback"]) {
          const search = new GpsSearch(json, fs);
          search.begin(1, end, undefined, iq);
          let result;
          let j = 0;
          const t = performance.now();
          while (!result && j < count) {
            if (mode === "cpu" || (mode === "fallback" && j > 0)) {
              result = search.step();
              j++;
            } else {
              const amount = Math.min(count - j, kernel.limit);
              const v = await kernel.run(
                j,
                amount,
                j === 0 ? search.spectra() : undefined
              );
              result = search.correlations(v);
              j += amount;
            }
          }
          const peak = JSON.parse(result);
          results.push({
            ms: performance.now() - t,
            hz: peak.dopplerHz,
            phase: peak.codeDelayChips,
            metric: peak.metric,
            accepted: peak.accepted
          });
          search.free();
        }
        summary.push(results);
        rx.free();
        gen.free();
        kernel.dispose();
      }
      return summary;
    });
    for (const [cpu, gpu, recovered] of acquisitions) {
      for (const test of [gpu, recovered]) {
        assert.ok(test.accepted && cpu.accepted);
        assert.ok(Math.abs(test.hz - cpu.hz) < 0.01);
        assert.ok(Math.abs(test.phase - cpu.phase) < 0.001);
        assert.ok(Math.abs(test.metric - cpu.metric) < 0.01);
      }
    }
    console.log(
      "L1 and L2C Doppler, code phase, acceptance and fallback passed"
    );
    // Exercise the production decoder path with one active repeater in a
    // bank of eight. Compare each audio sample, voice history and packet.
    const dmr = await page.evaluate(async () => {
      const B = 65536;
      const F = 2400000;
      const offsets = [
        -537500, -386250, -287500, -81250, 118750, 308750, 463750, 607500
      ];
      const {drainReports} = await import("/scripts/gpu-runtime.mjs");
      const {DmrSignal} = await import("/src/dmr/fixtures.ts");
      const {dmrPlugin} = await import("/src/dsp/dmr-plugin.ts");
      const {defaults} = await import("/src/model.ts");
      const center = 438400000;
      const settings = {
        ...defaults,
        decoder: "dmr",
        center,
        channel: center + offsets[0],
        bandwidth: 12500,
        dmr: {
          ...defaults.dmr,
          capacity: {
            enabled: true,
            color: 3,
            repeaters: offsets.map((f, j) => ({
              number: j + 1,
              hz: center + f
            }))
          }
        }
      };
      const gen = new DmrSignal();
      const live = gen.process(center, B * 225, center + offsets[0]);
      const output = {};
      const reference = [];
      for (const key of ["wasm", "webgpu"]) {
        const dec = await dmrPlugin(
          {...settings, acceleration: key === "wasm" ? "cpu" : "gpu"},
          {
            sampleRate: F,
            format: "cu8",
            referenceTime: "2026-12-01T12:34:06.123Z"
          }
        );
        let pcm = 0;
        let clips = 0;
        let last;

        for (let i = 0; i < 225; i++) {
          const part = live.subarray(i * B * 2, (i + 1) * B * 2);
          if (i % 10 === 0) {
            await new Promise((r) => setTimeout(r, 1));
          }
          const events = await dec.processAsync(part, i * B);
          for (const e of events) {
            if (e.type === "telemetry") {
              last = e.batch;
            }
            if (e.type === "audio") {
              const expected = reference.at(clips);
              if (key === "wasm") {
                reference.push(e.samples);
              } else if (
                !expected ||
                expected.length !== e.samples.length ||
                e.samples.some((x, k) => x !== expected.at(k))
              ) {
                throw Error("DMR playback diverged at clip " + clips);
              }
              clips++;
              pcm += e.samples.length;
            }
          }
        }

        last = dec.finish().find((e) => e.type === "telemetry").batch;
        dec.dispose();
        Object.assign(output, {
          [key]: {
            pcm,
            clips,
            bursts: last?.bursts,
            packets: last?.packets,
            privacy: last?.privacy,
            errors: last?.rejected,
            calls: last?.calls.map((c) => [
              c.Target,
              c.Source,
              c.bursts,
              c.Suppression
            ])
          }
        });
      }
      return {...output, checks: drainReports()};
    });
    assert.ok(dmr.wasm.clips > 0 && dmr.wasm.packets > 0);
    assert.deepEqual(dmr.webgpu, dmr.wasm);
    assert.ok(
      dmr.checks.some(
        (c) => c.workload === "DMR FIR · 8 channels" && c.backend === "WebGPU"
      )
    );
    console.log(
      "Identical DMR voice PCM and packet totals",
      dmr.wasm.clips,
      "clips"
    );
    const banks = await page.evaluate(async () => {
      const {Channelizer, default: init} =
        await import("/src/wasm/dsp_core.js");
      await init();
      const {ChannelBank, cicTaps} = await import("/src/gpu/bank.ts");
      const {NfmDecoder, default: nfm} = await import("/src/wasm/nfm.js");
      await nfm();
      const {drainReports} = await import("/scripts/gpu-runtime.mjs");
      const offsets = [
        -537500, -386250, -287500, -81250, 118750, 308750, 463750, 607500
      ];
      const reports = [];
      for (const fm of [false, true]) {
        const create = () =>
          offsets.map((hz) =>
            fm
              ? new NfmDecoder(hz, 12500, 2500, -120)
              : new Channelizer(hz, 6250, 1201, 50)
          );
        const a = create();
        const b = create();
        const bank = new ChannelBank(
          "gpu",
          fm ? "NFM" : "DMR",
          a,
          offsets,
          fm ? cicTaps() : a[0].coefficients(),
          fm ? 25 : 50
        );
        let pos = 0;
        let max = 0;
        let err = 0;
        let power = 0;
        for (let j = 0; j < 20; j++) {
          const iq = new Uint8Array(2 * (j === 13 ? 41 : 65536 - j));
          for (let i = 0; i < iq.length / 2; i++) {
            const k = i + pos;
            const t =
              (2 * Math.PI * offsets[0] * k) / 2400000 +
              1.8 * Math.sin((2 * Math.PI * k) / 2400);
            iq[i * 2] = Math.round(128 + 81 * Math.cos(t));
            iq[i * 2 + 1] = Math.round(128 + 81 * Math.sin(t));
          }
          if (j === 6) {
            for (
              let z = 0;
              z < 100 && !bank.trial.ready && bank.trial.available;
              z++
            ) {
              await new Promise((r) => setTimeout(r, 10));
            }
          }
          if (j === 17) {
            bank.dispose();
          }
          const blocks = await bank.run(iq);
          b.forEach((c, l) => {
            const ref = c.process(iq);
            const out = blocks.at(l);
            if (ref.length !== out.length) {
              throw Error("bank sample clock");
            }
            if (!fm || l === 0) {
              for (const [i, sample] of ref.entries()) {
                const error = sample - out.at(i);
                max = Math.max(max, Math.abs(error));
                err += error ** 2;
                power += sample ** 2;
              }
            }
          });
          pos += iq.length / 2;
        }
        reports.push({
          max,
          error: Math.sqrt(err / power),
          decision: drainReports()?.at(-1)
        });
        bank.dispose();
        [...a, ...b].forEach((c) => c.free());
      }
      return reports;
    });
    console.log(banks);
    for (const check of banks) {
      assert.equal(check.decision?.backend, "WebGPU");
      assert.ok(check.max < 0.0005 && check.error < 0.0001);
    }
    const estimate = await page.evaluate(async () => {
      const {BiasEstimator, automaticBiasStep} =
        await import("/src/meteor/bias.ts");
      const {transformTrial} = await import("/src/gpu/trial.ts");
      const {drainReports} = await import("/scripts/gpu-runtime.mjs");
      const trial = transformTrial("gpu", "meteor");
      const estimator = new BiasEstimator(240000);
      let seed = 169;
      let sample = 0;
      let i = 0;
      let q = 0;
      const sign = () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return seed < 2147483648 ? 0.03 : -0.03;
      };
      for (let n = 0; n < 86; n++) {
        const block = new Float32Array(65534);
        for (let pair = 0; pair < block.length / 2; pair++, sample++) {
          if ((sample * 3) % 10 < 3) {
            i = sign();
            q = sign();
          }
          const t = (-2 * Math.PI * 607.3 * sample) / 240000;
          block[2 * pair] = i * Math.cos(t) - q * Math.sin(t);
          block[2 * pair + 1] = i * Math.sin(t) + q * Math.cos(t);
        }
        await estimator.feedAsync(block, -2000, sample / 240000, trial);
        if (n % 10 === 0) {
          await new Promise((r) => setTimeout(r, 1));
        }
      }
      trial.dispose();
      return [
        automaticBiasStep(estimator.snapshot(sample / 240000), 0, false),
        drainReports()?.[0]
      ];
    });
    console.log(estimate);
    assert.equal(estimate[0], -2607);
    assert.equal(estimate[1]?.backend, "WebGPU");
    const [rf, search, meteor] = await page.evaluate(async () => {
      const {hardware} = await import("/scripts/gpu-runtime.mjs");
      const {fftKernel} = await import("/src/gpu/fft.ts");
      const {spectrum} = await import("/src/dsp/spectrum.ts");
      const hw = await hardware("gpu", "test");
      if (!hw) {
        throw Error("hardware unavailable");
      }
      const results = [];
      for (const [kind, n, count] of [
        ["display", 8192, 1],
        ["search", 2048, 32],
        ["meteor", 32768, 1]
      ]) {
        const a = await fftKernel(hw, kind);
        const iq =
          kind === "meteor"
            ? new Float32Array(n * 2)
            : new Uint8Array(n * count * 2);
        for (let i = 0; i < iq.length / 2; i++) {
          const t = (2 * Math.PI * (234 + Math.floor(i / n)) * i) / n;
          for (let j = 0; j < 2; j++) {
            const v = 0.75 * (j ? Math.sin(t) : Math.cos(t));
            iq[i * 2 + j] =
              kind === "meteor" ? v : Math.round(127.5 + 127.5 * v);
          }
        }
        const out = await a.run(iq);
        const peaks = [];
        for (let j = 0; j < out.length; j += n) {
          const slice = out.subarray(j, j + n);
          const max = Math.max(...slice);
          peaks.push([slice.indexOf(max), max]);
        }
        if (kind === "display") {
          const cpu = spectrum(iq, n);
          if (Math.abs(cpu[4096 + 234] - peaks[0][1]) > 0.001) {
            throw Error("RF peak mismatch");
          }
        }
        results.push(peaks);
        a.dispose();
      }
      return results;
    });
    assert.equal(rf[0][0], 4330);
    assert.equal(search.length, 32);
    search.forEach(([index, power], j) => {
      assert.equal(index, 1258 + j);
      assert.ok(Math.abs(power - 0.5625) < 0.003);
    });
    assert.deepEqual(
      meteor.map(([index]) => index),
      [234, 936]
    );
    const multiplex = await page.evaluate(async () => {
      const {hardware} = await import("/scripts/gpu-runtime.mjs");
      const {multiplexKernel} = await import("/src/gpu/fft.ts");
      const {MultiplexAnalyzer, MULTIPLEX_AVERAGE_SECONDS} =
        await import("/src/dsp/multiplex-spectrum.ts");
      const hw = await hardware("gpu", "test");
      let maxError = 0;
      let seed = 23;
      for (const rate of [192000, 240000]) {
        const cpu = new MultiplexAnalyzer(rate);
        const n = cpu.fftSize;
        const windows = Math.ceil(rate / (10 * n));
        const history = new Float64Array(cpu.snapshot().bins.length);
        const kernel = await multiplexKernel(
          hw,
          n,
          windows,
          1 - Math.exp(-n / (rate * MULTIPLEX_AVERAGE_SECONDS)),
          history
        );
        // Seed from an already-running display, then change the signal and
        // check both the new peaks and decay of the previous spectrum.
        for (let b = 0; b < 5; b++) {
          const samples = Float32Array.from({length: n * windows}, (_, i) => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            const t = (2 * Math.PI * i) / rate;
            return (
              0.23 +
              0.005 * (seed / 2 ** 32 - 0.5) +
              (b === 0 ? 0.4 : 0.09) * Math.sin(t * 19000) +
              (b === 2 ? 0.03 : 0) * Math.cos(t * 57000)
            );
          });
          cpu.push(samples);
          const {bins} = cpu.snapshot();
          if (!b) {
            history.set(bins.map((db) => 10 ** (db / 10)));
            continue;
          }
          const power = await kernel.run(samples);
          if (power.length !== bins.length) {
            throw Error("Wrong multiplex bin count");
          }
          bins.forEach((db, k) => {
            maxError = Math.max(
              maxError,
              Math.abs(db - 10 * Math.log10(power.at(k)))
            );
          });
        }
        kernel.dispose();
      }
      return maxError;
    });
    console.log("WFM multiplex max bin error (dB)", multiplex);
    assert.ok(multiplex < 0.05);
    const differences = await page.evaluate(async () => {
      const {SearchSampler} = await import("/src/find-frequency/sampler.ts");
      const {hardware} = await import("/scripts/gpu-runtime.mjs");
      const {fftKernel} = await import("/src/gpu/fft.ts");
      const ready = await fftKernel(await hardware("gpu", "test"), "search");
      const make = () =>
        new SearchSampler(
          {id: 1, usableRate: 2300000, seconds: 0.23, reactionSeconds: 0.01},
          430e6,
          2400000
        );
      const cpu = make();
      const gpu = make();
      let a;
      let b;
      let seed = 19381;
      for (let i = 0; i < 20 && !a; i++) {
        const block = Uint8Array.from({length: 131070}, (_, k) => {
          seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
          return Math.round(
            128 + ((seed >>> 26) - 32) + (i === 6 ? 80 * Math.cos(k * 0.17) : 0)
          );
        });
        a = cpu.push(block)?.result;
        b = (
          await gpu.pushAsync(block, {
            ready,
            available: true,
            record() {},
            fail(e) {
              throw e;
            }
          })
        )?.result;
      }
      ready.dispose();
      return [
        Math.abs(a.frames - b.frames),
        Math.abs(a.clipping - b.clipping),
        ...[
          [a.mean, b.mean],
          [a.peak, b.peak],
          [a.hits, b.hits]
        ].map(([left, right]) =>
          Math.max(...left.map((p, k) => Math.abs(p - right.at(k))))
        )
      ];
    });
    assert.ok(
      differences.every((d) => d < 1e-5),
      JSON.stringify(differences)
    );
  }
  const controls = page.locator(".acceleration-control");
  const mode = page.getByLabel("DSP acceleration");
  await mode.selectOption("cpu");
  await page.reload();
  await expect(mode).toHaveValue("cpu");
  await mode.selectOption("gpu");
  await page.getByRole("button", {name: "Try FM test signal"}).click();
  const plot = page.locator("canvas").first();
  const signal = () =>
    plot.evaluate((c) => {
      const ctx = c.getContext("2d");
      const pixels = (y, h) => ctx.getImageData(52, y, c.width - 68, h).data;
      return [
        pixels(30, Math.round(c.height * 0.49) - 30).filter(
          (x, i) => i % 4 === 1 && x > 180
        ).length,
        pixels(Math.round(c.height * 0.49 + 44), 5).filter(
          (x, i) => i % 4 === 1 && x > 30
        ).length
      ];
    });
  await expect(controls).toContainText(
    "Spectrum and waterfall · " + (hardware ? "WebGPU" : "CPU"),
    {timeout: 10000}
  );
  await expect(controls).not.toContainText("WFM multiplex");
  await page
    .getByRole("button", {name: "Multiplex spectrum", exact: true})
    .click();
  await expect(controls).toContainText(
    "WFM multiplex plot · " + (hardware ? "WebGPU" : "CPU"),
    {timeout: 10000}
  );
  if (hardware) {
    await expect(controls).toContainText("WFM multiplex FFT · WebGPU", {
      timeout: 10000
    });
  }
  await expect
    .poll(async () => (await signal()).every((n) => n > 15))
    .toBe(true);
  console.log(await controls.locator("details").textContent());
  await page.getByRole("button", {name: "Freeze view"}).click();
  await page.waitForTimeout(120);
  const snapshot = () => plot.evaluate((c) => c.toDataURL());
  const before = await snapshot();
  await page.waitForTimeout(180);
  assert.equal(before === (await snapshot()), true, "frozen image changed");
  await page.getByRole("button", {name: "Resume view"}).click();
  await page.setViewportSize({width: 390, height: 844});
  await expect
    .poll(async () => (await signal()).every((n) => n > 15))
    .toBe(true);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    ),
    true
  );
  if (hardware) {
    await page.evaluate(async () => {
      const {hardware} = await import("/scripts/gpu-runtime.mjs");
      (await hardware("gpu", "test")).device.destroy();
    });
    await expect(controls).toContainText("Spectrum and waterfall · CPU", {
      timeout: 10000
    });
    await expect(controls).toContainText("WFM multiplex plot · CPU", {
      timeout: 10000
    });
    await expect(controls).toContainText("WFM multiplex FFT · WebGPU");
    await expect
      .poll(async () => (await signal()).every((n) => n > 15))
      .toBe(true);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

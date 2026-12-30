import {expect, it, vi} from "vitest";
import {writeFileSync, openSync, closeSync, readSync} from "node:fs";
import createMeteor from "../wasm-meteor/meteor";
import {meteorEngine} from "./engine";
import {importMeteorProfile} from "./profile";
import type {DecoderInput} from "./model";
import {wasmBinary, settings, hash, collector} from "./engine.fixture";
import {privateEnabled, recordedPass} from "./recorded-pass.fixture";

it.skipIf(!privateEnabled)(
  "matches the original modern M2-3 real pass recovery, including historical Doppler",
  async () => {
    const {profile, file, channels} = recordedPass();
    const imported = importMeteorProfile(profile, settings);
    const native = await createMeteor({wasmBinary});
    const c = collector();
    const input: DecoderInput = {
      sampleRate: imported.sampleRate,
      format: imported.format,
      replay: {...imported.options, autoBias: false}
    };
    const plugin = meteorEngine(imported.settings, native, input);
    const fd = openSync(file, "r");
    const bytes = Buffer.alloc(131072);
    let samples = 0;
    const start = performance.now();
    try {
      for (;;) {
        const count = readSync(fd, bytes, 0, bytes.length, null);
        if (!count) {
          break;
        }
        c.take(plugin.process(bytes.subarray(0, count), samples));
        samples += count / 2;
      }
    } finally {
      closeSync(fd);
    }
    c.take(plugin.process(new Uint8Array(), samples));
    expect(c.status()).toMatchObject({
      frames: 1891,
      packets: 7467,
      strips: 7295
    });
    expect(
      c.images.images().map((i) => ({
        apid: i.apid,
        width: i.width,
        height: i.height,
        sha256: hash(i.pixels)
      }))
    ).toEqual(channels);
    console.log("Real modern pass:", {
      seconds: samples / input.sampleRate,
      decodeSeconds: (performance.now() - start) / 1000,
      status: c.status()
    });
    plugin.dispose();
  },
  90000
);

it.skipIf(!privateEnabled)(
  "automatically acquires real live-shaped IQ from zero bias without changing saved manual tuning",
  async () => {
    const {profile, file, start: recordingStart} = recordedPass();
    const imported = importMeteorProfile(profile, settings);
    let samples = 0;
    const clock = vi
      .spyOn(Date, "now")
      .mockImplementation(() => recordingStart + (samples / 1200000) * 1000);
    const native = await createMeteor({wasmBinary});
    const c = collector();
    const live = {
      ...imported.settings,
      meteor: {
        ...imported.settings.meteor,
        frequencyBiasHz: 0,
        carrierLimitHz: 200,
        reacquireSeconds: 1,
        autoBias: true
      }
    };
    const plugin = meteorEngine(live, native, {
      sampleRate: 1200000,
      format: "cu8"
    });
    const fd = openSync(file, "r");
    const bytes = Buffer.alloc(131072);
    const start = performance.now();
    let observedImages = 0;
    try {
      for (;;) {
        const count = readSync(fd, bytes, 0, bytes.length, null);
        if (!count) {
          break;
        }
        const events = plugin.process(bytes.subarray(0, count), samples);
        c.take(events);
        samples += count / 2;
        observedImages += events.filter((e) => e.type === "image").length;
      }
      c.take(plugin.process(new Uint8Array(), samples));
      console.log("Real-time AFC on original IQ:", {
        seconds: samples / 1200000,
        decodeSeconds: (performance.now() - start) / 1000,
        status: c.status(),
        observedImages
      });
      writeFileSync(
        "artifacts/meteor-afc-live-result.json",
        JSON.stringify(
          {
            seconds: samples / 1200000,
            decodeSeconds: (performance.now() - start) / 1000,
            status: c.status(),
            observedImages
          },
          null,
          2
        )
      );
      expect(c.status()!.bias!.confidence).toBe("high");
      expect(Math.abs(c.status()!.bias!.hz! + 2607.2765)).toBeLessThan(40);
      expect(Math.abs(c.status()!.bias!.appliedHz + 2607.2765)).toBeLessThan(
        60
      );
      expect(c.status()!.bias!.configuredHz).toBe(0);
      expect(c.status()!.bias!.adjustments).toBeGreaterThan(0);
      expect(c.status()!.frames).toBeGreaterThan(300);
      expect(c.status()!.strips).toBeGreaterThan(1000);
      expect(observedImages).toBeGreaterThan(0);
      expect(live.meteor.frequencyBiasHz).toBe(0);
    } finally {
      closeSync(fd);
      plugin.dispose();
      clock.mockRestore();
    }
  },
  120000
);

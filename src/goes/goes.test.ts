import {expect, it} from "vitest";
import * as native from "../wasm/goes";
import {goesPlugin} from "../dsp/goes-plugin";
import {decoderTransfers} from "../dsp/decoder-events";
import {addBatch, type Archive} from "./archive";
import {GoesSignal} from "./fixtures";
import {GOES_HZ} from "./model";
import {settings} from "./goes.fixture";

it("locks on offset CU8, corrects four interleaved RS lanes and transfers both segments, a bulletin and diagnostics", async () => {
  const plugin = await goesPlugin(settings);
  const signal = new GoesSignal(-34200, 8);
  let archive: Archive | null = null;
  let first = 0;
  for (let n = 0; n < 51; n++) {
    const samples = n % 2 ? 55555 : 47891;
    const out = plugin.process(signal.process(settings.center, samples), first);
    first += samples;
    if (n === 50) {
      out.push(...plugin.finish!());
    }
    for (const e of structuredClone(out, {transfer: decoderTransfers(out)})) {
      if (e.type === "telemetry" && e.protocol === "goes") {
        archive = addBatch(archive, e.batch);
      }
    }
  }
  plugin.dispose();
  expect(archive?.status.valid).toBeGreaterThan(48);
  expect(archive?.status.corrected).toBe(archive!.status.valid * 8);
  expect(archive?.status.crcErrors).toBe(0);
  expect(Math.abs(archive!.status.offset + 34200)).toBeLessThan(300);
  expect(
    archive?.scans.find((s) => s.rows.size === 192)?.rows.get(99)?.length
  ).toBe(192);
  expect(
    archive?.files.some(
      (f) =>
        f.kind === "EMWIN" &&
        new TextDecoder().decode(f.data).includes("Synthetic EMWIN")
    )
  ).toBe(true);
}, 15000);

it("reacquires after signal loss and never treats noise or uncorrectable blocks as HRIT", () => {
  const rx = new native.GoesReceiver(2400000, 0, 0);
  try {
    for (const [offset, errors, lock] of [
      [65000, 0, true],
      [65000, 84, false],
      [-40100, 0, true]
    ] as const) {
      const before = rx.valid();
      const signal = new GoesSignal(offset, errors);
      for (let i = 0; i < 14; i++) {
        rx.process(signal.process());
      }
      expect(rx.locked()).toBe(lock);
      expect(rx.valid() > before).toBe(lock);
      const valid = rx.valid();
      for (let i = 0; i < 6; i++) {
        rx.process(new Uint8Array(65536 * 2).fill(128));
      }
      expect(rx.valid()).toBe(valid);
      expect(rx.locked()).toBe(false);
    }
  } finally {
    rx.free();
  }
}, 15000);

it.each(["cs16", "cf32"] as const)(
  "handles signed and floating point %s IQ without resetting on small chunks",
  (fmt) => {
    const rx = new native.GoesReceiver(2400000, 0, fmt === "cs16" ? 1 : 2);
    const signal = new GoesSignal(0);
    try {
      for (let i = 0; i < 33; i++) {
        const samples = signal.process(GOES_HZ, 8193);
        const words =
          fmt === "cs16"
            ? Int16Array.from(samples, (v) => (v - 128) * 256)
            : Float32Array.from(samples, (v) => (v - 128) / 128);
        rx.process(new Uint8Array(words.buffer));
      }
      expect(rx.valid()).toBeGreaterThan(3);
    } finally {
      rx.free();
    }
  }
);

import {readFile} from "node:fs/promises";
import {deflateRawSync, crc32} from "node:zlib";
import {beforeAll, expect, it} from "vitest";
import * as native from "../wasm/goes";
import {goesPlugin} from "../dsp/goes-plugin";
import {decoderTransfers} from "../dsp/decoder-events";
import {defaults, moveCenter, validateSettings} from "../model";
import {inspectIqReplay} from "../recording/replay";
import {addBatch, type Archive} from "./archive";
import {Assembler, crc16} from "./assembler";
import {GoesSignal, demoPackets, multiplex, packet} from "./fixtures";
import {GOES_BAND, GOES_HZ} from "./model";
import {payload, Session} from "./products";

beforeAll(async () => {
  await native.default({
    module_or_path: await readFile(
      new URL("../wasm/goes_bg.wasm", import.meta.url)
    )
  });
});
const settings = {
  ...defaults,
  decoder: "goes" as const,
  center: GOES_HZ - 180000,
  channel: GOES_HZ,
  bandwidth: GOES_BAND
};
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
it("validates fixed channel and SigMF bandwidth, rates and sample formats", async () => {
  expect(() =>
    validateSettings(moveCenter(settings, GOES_HZ + 700000))
  ).toThrow(/inside/);
  expect(() => validateSettings({...settings, channel: GOES_HZ - 1})).toThrow(
    /1694/
  );
  const file = new File([new Uint8Array(4096)], "goes.sigmf-data");
  const meta = (rate: number) =>
    new File(
      [
        JSON.stringify({
          global: {"core:sample_rate": rate, "core:datatype": "ci16_le"},
          captures: [{"core:frequency": GOES_HZ}]
        })
      ],
      "goes.sigmf-meta"
    );
  const request = await inspectIqReplay(file, meta(5000000), settings);
  expect(request.source.format).toBe("cs16");
  expect(request.settings.center).toBe(GOES_HZ);
  expect(request.settings.channel).toBe(GOES_HZ);
  await expect(inspectIqReplay(file, meta(1000000), settings)).rejects.toThrow(
    /sample rate/
  );
});
it("isolates channels, ignores duplicate frames, handles count rollover and discards a corrupt packet", () => {
  const a = new Assembler(native);
  expect(crc16(new TextEncoder().encode("123456789"))).toBe(0x29b1);
  const frames = multiplex(demoPackets(9), 0xfffffe);
  for (const f of frames) {
    a.push(f, 0);
    a.push(f, 1);
    const other = f.slice();
    other[1] = 15;
    a.push(other, 0);
  }
  expect(a.take()).toMatchObject({
    files: 6,
    lines: 384,
    missing: 0,
    crcErrors: 0
  });
  const bad = frames[0].slice();
  bad[44] ^= 1;
  a.push(bad, 2);
  expect(a.take().crcErrors).toBe(1);
});
it("handles a split packet header, an out-of-order image and dropped frames without presenting a partial file as complete", () => {
  const p = demoPackets(7);
  const filler = packet(3, 0, Array(864).fill(0), 2047);
  const a = new Assembler(native);
  const frames = multiplex(
    [filler, p[0], ...p.slice(14), ...p.slice(1, 14)],
    0
  );
  expect(frames[1][8]).toBe(p[0][2]);
  for (const f of frames) {
    a.push(f, 1);
  }
  const result = a.take();
  expect(result.files).toBe(3);
  expect(result.strips[0].y).toBe(96);
  const b = new Assembler(native);
  frames.forEach((f, n) => {
    if (n !== 4) {
      b.push(f, 1);
    }
  });
  const damaged = b.take();
  expect(damaged.missing).toBe(1);
  expect(damaged.files).toBe(2);
  expect(damaged.discarded).toBeGreaterThan(0);
});
it("decodes a reference libsz Rice scanline, strips padding and keeps missing rows empty", () => {
  // libaec 1.1.5 SZ_BufftoBuffCompress, options=177, bpp=8, ppb=32, pps=37.
  const packed = Uint8Array.from(
    Buffer.from("601fc7f8ff1fed552d552d552d551000524fffffff", "hex")
  );
  const expected = Uint8Array.from({length: 37}, (_, i) => i % 8);
  expect(native.rice_line(packed, 37, 32, 177)).toEqual(expected);
  expect(native.rice_line(packed.subarray(0, 3), 37, 32, 177).length).toBe(0);
  const f = new Session(2, 22, 0, native, () => {});
  f.append(
    Uint8Array.of(
      0,
      0,
      16,
      0,
      0,
      0,
      0,
      32,
      0,
      0,
      0,
      0,
      0,
      0,
      3,
      120,
      1,
      0,
      9,
      8,
      0,
      37,
      0,
      3,
      1,
      131,
      0,
      7,
      0,
      177,
      32,
      1
    ),
    0,
    0
  );
  expect(f.append(packed, 0, 1)?.pixels).toEqual(expected);
  expect(f.append(packed, 1, 2)?.y).toBe(2);
  expect(() => f.finish(3)).toThrow(/Incomplete/);
});
it("reads EMWIN ZIP data descriptors with a verified central directory and falls back on bad CRC or oversized claims", () => {
  const info = {name: "test.lrit", product: 9, seconds: 0, vc: 22};
  const body = Buffer.from("FORECAST TEST");
  const packed = deflateRawSync(body);
  const name = Buffer.from("forecast.TXT");
  const c = 30 + name.length + packed.length + 16;
  const end = c + 46 + name.length;
  const zip = Buffer.alloc(end + 22);
  zip.writeUInt32LE(0x04034b50, 0);
  zip[6] = 8;
  zip[8] = 8;
  zip[26] = name.length;
  name.copy(zip, 30);
  packed.copy(zip, 30 + name.length);
  zip.writeUInt32LE(0x02014b50, c);
  zip[c + 8] = 8;
  zip[c + 10] = 8;
  zip.writeUInt32LE(crc32(body), c + 16);
  zip[c + 20] = packed.length;
  zip[c + 24] = body.length;
  zip[c + 28] = name.length;
  name.copy(zip, c + 46);
  zip.writeUInt32LE(0x06054b50, end);
  zip[end + 10] = 1;
  zip.writeUInt32LE(c, end + 16);
  const result = () => payload(info, 2, zip, true, native);
  expect(result().name).toBe("forecast.TXT");
  expect(Buffer.from(result().data).equals(body)).toBe(true);
  zip[c + 16] ^= 1;
  expect(result().kind).toBe("ZIP");
  zip.writeUInt32LE(0xffffffff, c + 24);
  expect(result().kind).toBe("ZIP");
});

it("uses the stereo WAV data chunk and recorded sample rate with the chosen RF center", async () => {
  // A padded, odd-length JUNK record precedes the two-channel PCM16 data.
  const wav = Buffer.alloc(54 + 4096);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(5000000, 24);
  wav.writeUInt32LE(20000000, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("JUNK", 36);
  wav.writeUInt32LE(1, 40);
  wav.write("data", 46);
  wav.writeUInt32LE(4096, 50);
  const request = () =>
    inspectIqReplay(new File([wav], "input.wav"), undefined, settings);
  expect((await request()).source).toMatchObject({
    center: settings.center,
    offset: 54,
    length: 4096,
    format: "cs16",
    sampleRate: 5000000
  });
  wav.writeUInt16LE(1, 22);
  await expect(request()).rejects.toThrow(/two channels/);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(4098, 50);
  await expect(request()).rejects.toThrow(/Truncated/);
});

it("retains a bounded history of distinct scans and products while updating rows immutably", () => {
  const frames = multiplex(demoPackets(0), 0);
  const a = new Assembler(native);
  frames.forEach((f) => a.push(f, 0));
  const {products, strips, ...counts} = a.take();
  const batch = {
    ...counts,
    source: "live" as const,
    seconds: 1,
    rate: 2400000,
    locked: true,
    offset: 0,
    quality: 1,
    valid: frames.length,
    rejected: 0,
    corrected: 0,
    viterbi: 0,
    constellation: new Float32Array(),
    products: Array.from({length: 121}, (_, i) => ({
      ...products[0],
      seconds: i
    })),
    strips: Array.from({length: 17}, (_, i) => ({
      ...strips[0],
      key: String(i)
    }))
  };
  const snapshot = addBatch(null, batch);
  expect(snapshot.files).toHaveLength(120);
  expect(snapshot.files.at(-1)?.seconds).toBe(1);
  expect(snapshot.scans).toHaveLength(16);
  expect(snapshot.scans.at(-1)?.key).toBe("1");
  const next = addBatch(snapshot, {
    ...batch,
    products: [],
    strips: [{...strips[1], key: "1"}]
  });
  expect(next.scans[0].key).toBe("1");
  expect(next.scans[0].rows.size).toBeGreaterThan(
    snapshot.scans.at(-1)!.rows.size
  );
  const large = new Uint8Array(8 * 1024 * 1024);
  const capped = addBatch(snapshot, {
    ...batch,
    strips: [],
    products: batch.products.slice(0, 5).map((f) => ({...f, data: large}))
  });
  expect(capped.files).toHaveLength(4);
});

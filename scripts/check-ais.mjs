import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createReadStream } from "node:fs";
import create from "../src/wasm-ais/ais.js";
import {
  createAisFixture,
  aisVectors,
  aisWireBits,
  crcX25,
} from "../src/ais/fixtures.ts";
import { parseAis, aisNmea } from "../src/ais/parse.ts";

await mkdir("artifacts/ais", { recursive: true });
const native = await create({
  wasmBinary: await readFile("src/wasm-ais/ais.wasm"),
});
const pointer = native._malloc(65536 * 8);
assert.equal(crcX25(new TextEncoder().encode("123456789")), 0x906e);
function decode(
  bytes,
  rate = 2400000,
  format = 0,
  center = 162000000,
  mask = 3,
  chunks = [65536],
) {
  const r = native._ais_init(rate, center, format, mask);
  assert(r, "AIS initialization");
  const stride = 2 << format,
    frames = [];
  let at = 0,
    block = 0;
  const start = performance.now();
  while (at < bytes.length) {
    const size = Math.min(
        chunks[block++ % chunks.length] * stride,
        bytes.length - at,
      ),
      input = bytes.subarray(at, at + size);
    native.HEAPU8.set(input, pointer);
    assert.equal(native._ais_process(r, pointer, input.length, at / stride), 1);
    frames.push(...JSON.parse(native.UTF8ToString(native._ais_take(r))));
    at += size;
  }
  const elapsed = performance.now() - start,
    stats = JSON.parse(native.UTF8ToString(native._ais_stats(r)));
  assert.equal(stats.dropped, 0);
  native._ais_free(r);
  return { frames, stats, elapsed };
}
const iq = createAisFixture(),
  whole = decode(iq),
  fragmented = decode(
    iq,
    2400000,
    0,
    162000000,
    3,
    [1, 17103, 65536, 97, 4153],
  );
assert.equal(whole.frames.length, 12);
assert.deepEqual(
  fragmented.frames,
  whole.frames,
  "Chunk boundaries must not change observations or timestamps",
);
for (const v of aisVectors.slice(0, 11))
  assert(
    whole.frames.some((f) => f.hex === v.hex && f.channel === v.channel),
    `Missing ${v.name}`,
  );
assert(
  whole.stats.channels.every(
    (c) => c.valid > 0 && c.preambles > 0 && c.flags > 0,
  ),
);
assert(whole.stats.channels.reduce((s, c) => s + c.rejectedFcs, 0) > 0);
const rfCases = [];
for (const [rate, ppm, offset] of [
  [96000, -50, -500],
  [250000, 50, 500],
  [2400000, 0, -1000],
  [2400000, 0, 1000],
]) {
  const signal = createAisFixture({
    sampleRate: rate,
    seconds: 0.7,
    ppm,
    offsetHz: offset,
    vectors: [
      { ...aisVectors[0], at: 0.1 },
      { ...aisVectors[4], at: 0.1 },
      { ...aisVectors[3], at: 0.3 },
    ],
  });
  const result = decode(signal, rate, 0, 162000000, 3, [17103, 97, 65536]);
  assert.equal(
    result.frames.length,
    3,
    `rate ${rate}, ppm ${ppm}, carrier ${offset}`,
  );
  rfCases.push({
    rate,
    ppm,
    offset,
    frames: result.frames.length,
    decoderMs: result.elapsed,
  });
}
for (const format of [1, 2]) {
  const converted = new Uint8Array(iq.length * (format === 1 ? 2 : 4)),
    view = new DataView(converted.buffer);
  for (let i = 0; i < iq.length; i++)
    if (format === 1) view.setInt16(i * 2, (iq[i] - 127.5) * 256, true);
    else view.setFloat32(i * 4, (iq[i] - 127.5) / 128, true);
  const result = decode(converted, 2400000, format);
  assert.deepEqual(result.frames, whole.frames, `Input format ${format}`);
}
const shiftedInput = createAisFixture({ center: 161850000 });
const shifted = decode(shiftedInput, 2400000, 0, 161850000);
assert.deepEqual(
  decode(shiftedInput, 2400000, 0, 161850000, 3, [17103, 97, 65536]).frames,
  shifted.frames,
);
assert.equal(
  shifted.frames.length,
  12,
  "Capture-center offset must preserve both absolute channel frequencies",
);
for (const channel of ["A", "B"]) {
  const v = aisVectors.find((v) => v.channel === channel),
    center = channel === "A" ? 161985000 : 162015000;
  const input = createAisFixture({
    sampleRate: 62500,
    center,
    seconds: 0.5,
    vectors: [{ ...v, at: 0.1 }],
  });
  const output = decode(input, 62500, 0, center, channel === "A" ? 1 : 2);
  assert.equal(output.frames.length, 1);
  assert.equal(output.frames[0].channel, channel);
}
// Repeated real bursts must survive de-duplication of phase hypotheses.
const repeats = decode(
  createAisFixture({
    seconds: 0.5,
    vectors: [
      { ...aisVectors[0], at: 0.1 },
      { ...aisVectors[0], at: 0.2 },
    ],
  }),
);
assert.equal(repeats.frames.length, 2);
const broken = decode(
  createAisFixture({
    seconds: 0.5,
    vectors: [{ ...aisVectors[0], at: 0.1, corrupt: true }],
  }),
);
assert.equal(broken.frames.length, 0);
const flag = aisWireBits(aisVectors[0].hex);
flag[25] ^= 1;
assert.equal(
  decode(
    createAisFixture({
      seconds: 0.5,
      vectors: [{ ...aisVectors[0], at: 0.1, wireBits: flag }],
    }),
  ).frames.length,
  0,
);
const badStuff = aisWireBits(aisVectors[0].hex);
let run = 0;
for (let i = 32; i < badStuff.length - 8; i++) {
  run = badStuff[i] ? run + 1 : 0;
  if (run === 5) {
    assert.equal(badStuff[i + 1], 0);
    badStuff.splice(i + 1, 1);
    break;
  }
}
assert.equal(
  decode(
    createAisFixture({
      seconds: 0.5,
      vectors: [{ ...aisVectors[0], at: 0.1, wireBits: badStuff }],
    }),
  ).frames.length,
  0,
  "Reject damaged bit stuffing",
);
const noise = createAisFixture({ seconds: 2, vectors: [] });
assert.equal(
  decode(noise).frames.length,
  0,
  "Noise must not manufacture vessels",
);
const gap = native._ais_init(2400000, 162000000, 0, 3);
native.HEAPU8.set(iq.subarray(0, 131072), pointer);
native._ais_process(gap, pointer, 131072, 0);
native._ais_process(gap, pointer, 131072, 65536 + 1000);
assert.equal(
  JSON.parse(native.UTF8ToString(native._ais_stats(gap))).discontinuities,
  1,
);
assert.equal(native._ais_process(gap, pointer, 3, 0), 0);
assert.equal(native._ais_process(gap, pointer, 4, NaN), 0);
native._ais_free(gap);
assert.equal(
  native._ais_init(62500, 162000000, 0, 3),
  0,
  "Both channels must actually be in band",
);
const receiver = native._ais_init(2400000, 162000000, 0, 3),
  memory = native.HEAPU8.buffer.byteLength;
let frames = 0;
const start = performance.now(),
  loops = process.env.AIS_LONG ? 300 : 10;
for (let iteration = 0; iteration < loops; iteration++)
  for (let at = 0; at < iq.length; at += 131072) {
    const block = iq.subarray(at, at + 131072);
    native.HEAPU8.set(block, pointer);
    assert.equal(
      native._ais_process(
        receiver,
        pointer,
        block.length,
        (iteration * iq.length + at) / 2,
      ),
      1,
    );
    frames += JSON.parse(
      native.UTF8ToString(native._ais_take(receiver)),
    ).length;
  }
const benchmark = {
  rfSeconds: loops * 2,
  decoderMs: performance.now() - start,
  frames,
  memoryBytes: native.HEAPU8.buffer.byteLength,
};
assert.equal(benchmark.memoryBytes, memory);
assert.equal(frames, loops * 12);
native._ais_free(receiver);
await writeFile("artifacts/ais/generated.cu8", iq);
await writeFile(
  "artifacts/ais/generated.sigmf-meta",
  JSON.stringify({
    global: {
      "core:datatype": "cu8",
      "core:sample_rate": 2400000,
      "core:description": "Generated AIS RF test, not live reception",
    },
    captures: [
      {
        "core:frequency": 162000000,
        "core:sample_start": 0,
        "core:datetime": "2026-12-07T12:00:00Z",
      },
    ],
  }),
);
await writeFile(
  "artifacts/ais/generated-decoded.json",
  JSON.stringify(whole.frames.map(parseAis), null, 2),
);
await writeFile(
  "artifacts/ais/generated.nmea",
  whole.frames.flatMap((f, i) => aisNmea(f, i)).join("\r\n") + "\r\n",
);
let recorded;
if (process.env.AIS_CAPTURE) {
  const r = native._ais_init(250000, 162000000, 1, 3),
    frames = [];
  let sample = 0;
  const start = performance.now();
  for await (const input of createReadStream(process.env.AIS_CAPTURE, {
    highWaterMark: 65536 * 4,
  })) {
    native.HEAPU8.set(input, pointer);
    assert(native._ais_process(r, pointer, input.length, sample));
    frames.push(...JSON.parse(native.UTF8ToString(native._ais_take(r))));
    sample += input.length / 4;
  }
  assert(
    frames.length >= 600,
    "Real SDRangel 60 s capture should recover at least 600 valid frames",
  );
  recorded = {
    rfSeconds: sample / 250000,
    decoderMs: performance.now() - start,
    frames: frames.length,
    channels: JSON.parse(native.UTF8ToString(native._ais_stats(r))).channels,
  };
  await writeFile(
    "artifacts/ais/decoded-real.json",
    JSON.stringify(frames, null, 2),
  );
  await writeFile(
    "artifacts/ais/parsed-real.json",
    JSON.stringify(frames.map(parseAis), null, 2),
  );
  await writeFile(
    "artifacts/ais/exported-real.nmea",
    frames.flatMap((f, i) => aisNmea(f, i)).join("\r\n") + "\r\n",
  );
  native._ais_free(r);
}
native._free(pointer);
await writeFile(
  "artifacts/ais/wasm-results.json",
  JSON.stringify(
    { generatedFrames: whole.frames.length, rfCases, benchmark, recorded },
    null,
    2,
  ),
);
console.log({
  generatedFrames: whole.frames.length,
  rfCases,
  benchmark,
  recorded,
});

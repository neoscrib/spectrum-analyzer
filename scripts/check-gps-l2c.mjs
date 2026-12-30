// Exercise the same block API used by the browser, with a deterministic
// 2.4 MSPS CM/CL signal, transmitter clock drift and two-second fades.
import assert from "node:assert/strict";
import {loadWasm} from "./wasm-receivers.mjs";

const engine = process.env.GPS_WASM_MODULE || "gps_simd";
const mod = await loadWasm(engine);
const {memory} = await mod.default();
const rate = 2400000;
const rf = 1227600000;
const config = {
  signal: "l2c",
  prns: [1],
  dopplerMaxHz: 2000,
  dopplerStepHz: 25,
  coherentMs: 20,
  noncoherent: 1,
  maxChannels: 16,
  workBudget: 8
};
const make = (overrides = {}) =>
  new mod.GpsReceiver(JSON.stringify({...config, ...overrides}), rate, 0, 0);
const state = (r) => JSON.parse(r.status());
const phase = (n) => 235.25 + (n * 1023000 * (1 + 1250 / rf + 0.25e-6)) / rate;
const error = (x) => Math.abs((((x % 20460) + 30690) % 20460) - 10230);
const source = new mod.GpsTestSource();
const rx = make();
let acquisition = 0;
let tracking = 0;
let firstPeak = false;
let frame = false;
let fade = false;
let bytes;
const seconds = Number(process.env.GPS_L2_SECONDS || 44);
let sample = 0;
for (let i = 0; sample < rate * seconds; i++) {
  const count = Math.min(
    [65536, 29003, 65521, 16673][i % 4],
    rate * seconds - sample
  );
  const iq = source.process(rf, count);
  const before = performance.now();
  sample += rx.process(iq, sample);
  tracking += performance.now() - before;
  if (!firstPeak || sample >= 38 * rate) {
    const t = performance.now();
    rx.search(8);
    if (!firstPeak) {
      acquisition += performance.now() - t;
    }
  }
  if (i % 8) {
    continue;
  }
  const s = state(rx);
  const c = s.channels[0];
  assert.equal(s.fix, null);
  if (!firstPeak && c) {
    const p = s.acquisition.results[0];
    assert(p.accepted && p.metric > p.threshold && p.secondaryRatio > 1.45);
    assert(Math.abs(p.dopplerHz - 1250) < 5);
    assert(error(p.codeDelayChips + phase(p.sample)) < 0.75);
    firstPeak = true;
  }
  const t = (sample / rate) % 40;
  if (t >= 3 && t < 38) {
    assert.equal(c?.state, "tracking");
    assert(c.cn0 > 30 && Math.abs(c.dopplerHz - 1250) < 5);
    assert(error(c.codePhaseChips - phase(sample)) < 0.45);
    assert.equal(c.clEpoch, Math.floor(phase(sample) / 20460) % 75);
    if (t > 27) {
      assert(c.bitSync && c.validSubframes > 0);
      assert(c.rawBits.length <= 1200 && s.subframes.length <= 64);
      assert(
        s.subframes.every(
          (f) =>
            f.id === 0 &&
            f.cnav.crcValid &&
            f.cnav.consistent &&
            f.bits.length === 300
        )
      );
      frame = true;
    }
  }
  if (s.losses && !c) {
    fade = true;
  }
  if (sample > rate * 37) {
    bytes ??= memory.buffer.byteLength;
  }
}
assert(firstPeak && fade && frame);
assert.equal(state(rx).channels[0].state, "tracking");
assert(memory.buffer.byteLength <= bytes + 4 * 1024 * 1024);
rx.process(new Uint8Array(4), sample + 300);
const reset = state(rx);
assert.equal(reset.gaps, 1);
assert.equal(
  reset.channels.length +
    reset.subframes.length +
    reset.acquisition.results.length,
  0
);
rx.free();
source.free();

for (const [prn, center, noncoherent] of [
  [2, rf, 1],
  [1, 0, 2],
  [1, rf, 4]
]) {
  const test = new mod.GpsTestSource();
  const r = make({prns: [prn], dopplerStepHz: 12.5, noncoherent});
  let n = 0;
  for (let i = 0; i < 35; i++) {
    n += r.process(test.process(center, 65536), n);
    r.search(16);
  }
  const out = state(r);
  assert(out.acquisition.searched > 0);
  assert.equal(out.acquisition.results[0].accepted, prn === 1 && center === rf);
  r.free();
  test.free();
}
console.log(
  engine,
  seconds,
  "s L2C, 161-bin search + verification",
  acquisition.toFixed(1),
  "ms, tracking",
  (tracking / seconds).toFixed(2),
  "ms/RF s, heap",
  (bytes / 1048576).toFixed(1),
  "MiB"
);

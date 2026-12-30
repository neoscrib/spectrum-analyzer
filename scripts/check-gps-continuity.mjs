// Two deterministic, independently spread BPSK signals with additive noise.
// Exercise actual shipped acquisition, tracking, lock detector and telemetry.
import assert from "node:assert/strict";
import {loadWasm} from "./wasm-receivers.mjs";
const {GpsReceiver} = await loadWasm(process.env.GPS_WASM_MODULE || "gps_simd");
const fs = 2400000;
const edge = fs * 1.5;
const stop = fs * 3;
const block = 65536;
function code(delay) {
  let a = 1023;
  let b = 1023;
  const x = [];
  const y = [];
  for (let k = 0; k < 1023; k++) {
    x.push(a >> 9);
    y.push(b >> 9);
    a = ((a << 1) & 1023) | (((a >> 2) ^ (a >> 9)) & 1);
    b =
      ((b << 1) & 1023) |
      (((b >> 1) ^ (b >> 2) ^ (b >> 5) ^ (b >> 7) ^ (b >> 8) ^ (b >> 9)) & 1);
  }
  return Float32Array.from({length: 2400}, (_, k) => {
    const chip = Math.floor((k * 1023) / 2400);
    return 1 - 2 * (x.at(chip) ^ y[(chip + 1023 - delay) % 1023]);
  });
}
const codes = [code(5), code(6)];
function generate(mode) {
  let seed = 3387;
  const noise = () =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24) / 5 - 25.5;
  const data = new Uint8Array((stop + block) * 2);
  for (let n = 0; n < data.length / 2; n++) {
    const active = n >= edge && n < edge + fs * 1.25;
    const a =
      active && (mode === "fade" || mode === "one")
        ? 0
        : 4 * codes[0][n % 2400] * (Math.floor(n / 48000) % 2 ? -1 : 1);
    const b =
      active && mode === "fade"
        ? 0
        : 4 *
          codes[1][(n + 731) % 2400] *
          (Math.floor((n + 731) / 96000) % 2 ? -1 : 1);
    const angle =
      active && mode === "carrier" ? ((n - edge) * 2 * Math.PI * 400) / fs : 0;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    data[n * 2] = Math.round(127.5 + noise() + a * c - b * s);
    data[n * 2 + 1] = Math.round(127.5 + noise() + b * c + a * s);
  }
  return data;
}
const clean = generate("clean");
function run({
  mode = "clean",
  slip = 0,
  base = 0,
  variable = false,
  delayed = false,
  search = false,
  explicit = false
} = {}) {
  const bytes = mode === "clean" ? clean : generate(mode);
  const receiver = new GpsReceiver(
    JSON.stringify({prns: [1, 2, 3], dopplerMaxHz: 500, noncoherent: 8}),
    fs,
    0,
    0
  );
  const lost = [];
  let last;
  let cells = 0;
  let reset;
  for (let at = 0, i = 0; at < stop; i++) {
    const length =
      variable && at >= edge ? [1, 251, 512, 3921, 13731, 65536][i % 6] : block;
    const n = Math.min(length, (at < edge ? edge : stop) - at);
    const src = at + (at >= edge ? slip : 0);
    if (at === edge) {
      const state = JSON.parse(receiver.status());
      assert.deepEqual(
        state.channels.filter((c) => c.state === "tracking").map((c) => c.prn),
        [1, 2]
      );
      if (delayed) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 135);
      }
    }
    assert.equal(
      receiver.process(
        bytes.subarray(2 * src, 2 * (src + n)),
        base + (explicit ? src : at)
      ),
      n
    );
    if (at < edge || search) {
      receiver.search(4);
    }
    const d = JSON.parse(receiver.diagnostics());
    if (d.resetExpectedSample !== null) {
      reset = d.resetExpectedSample;
    }
    if (at >= edge) {
      cells += d.cells;
    }
    assert.equal(d.omitted, 0);
    for (const l of d.losses) {
      assert(l.declaration.confirmed);
      assert(l.firstAbnormal.sample >= base + edge);
      assert(l.declaration.sample > l.firstAbnormal.sample);
      assert.equal(l.declaration.badScore, 701);
      assert.equal(l.firstAbnormal.badScore, 1);
      lost.push(l.declaration.prn);
    }
    at += n;
  }
  last = JSON.parse(receiver.status());
  receiver.free();
  assert.equal(last.gaps, explicit ? 1 : 0);
  assert.equal(last.sample, base + stop + (explicit ? slip : 0));
  assert.equal(last.losses, lost.length);
  if (explicit) {
    assert.equal(reset, base + edge);
  }
  return {lost: lost.sort((a, b) => a - b), channels: last.channels, cells};
}
const baseline = run();
assert.deepEqual(baseline.lost, []);
assert.deepEqual(run({delayed: true}), baseline);
assert.deepEqual(run({variable: true}), baseline);
const competing = run({search: true});
assert(competing.cells > 0);
assert.deepEqual(competing.channels, baseline.channels);
for (const boundary of [2 ** 30, 2 ** 31, 2 ** 32, 2 ** 40]) {
  const after = run({base: boundary - 2 ** 22});
  assert.deepEqual(after.lost, []);
  for (const [i, c] of after.channels.entries()) {
    assert.equal(c.codeEpoch, baseline.channels.at(i).codeEpoch);
    assert(Math.abs(c.dopplerHz - baseline.channels.at(i).dopplerHz) < 0.5);
    assert(
      Math.abs(c.codePhaseChips - baseline.channels.at(i).codePhaseChips) < 0.02
    );
  }
}
for (const mode of ["one", "carrier", "fade"]) {
  const {lost, channels} = run({mode});
  assert.deepEqual(lost, mode === "one" ? [1] : [1, 2], mode);
  if (mode === "one") {
    assert.equal(channels[0].state, "tracking");
  }
}
for (const n of [1, 2, 4, 8, 16, 32, 64, 128, 512, 1024, block]) {
  const missing = run({slip: n}).lost;
  const duplicated = run({slip: -n}).lost;
  console.log({samples: n, missing, duplicated});
  if (n <= 2) {
    assert.deepEqual(missing, []);
    assert.deepEqual(duplicated, []);
  }
  if (n >= 4) {
    assert.deepEqual(missing, [1, 2]);
    assert.deepEqual(duplicated, [1, 2]);
  }
}
for (const slip of [-block, 1, block]) {
  assert.deepEqual(run({slip, explicit: true}).channels, []);
}
console.log(
  "GPS real WASM continuity, delivery stalls, RF disturbances, acquisition and seeded rollover checks passed."
);

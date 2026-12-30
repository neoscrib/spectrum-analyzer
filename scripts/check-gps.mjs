import assert from "node:assert/strict";
import {createReadStream} from "node:fs";
import {mkdir, writeFile} from "node:fs/promises";
import {loadWasm} from "./wasm-receivers.mjs";

await mkdir("artifacts/gps", {recursive: true});
const {GpsReceiver, GpsTestSource} = await loadWasm(
  process.env.GPS_WASM_MODULE || "gps"
);
const options = {
  prns: [1],
  dopplerMaxHz: 3000,
  dopplerStepHz: 500,
  frequencyBiasHz: 0,
  coherentMs: 1,
  noncoherent: 16,
  maxChannels: 8,
  workBudget: 4,
  pfa: 0.001
};
const source = new GpsTestSource();
const receiver = new GpsReceiver(JSON.stringify(options), 2400000, 0, 0);
let sample = 0;
let decoderMs = 0;
let acquired = false;
let tracking = false;
let loss = false;
for (let block = 0; sample < 2400000 * 12; block++) {
  const count = Math.min(
    block % 7 === 0 ? 12346 : 65536,
    2400000 * 12 - sample
  );
  const iq = source.process(1575420000, count);
  const before = iq.slice();
  const start = performance.now();
  assert.equal(receiver.process(iq, sample), count);
  receiver.search(4);
  decoderMs += performance.now() - start;
  assert.deepEqual(iq, before, "GPS must not mutate recording/spectrum IQ");
  sample += count;
  if (block % 10 === 0) {
    const status = JSON.parse(receiver.status());
    acquired ||= status.channels.length > 0;
    tracking ||= status.channels.some((c) => c.state === "tracking");
    loss ||= status.losses > 0;
    assert.equal(
      status.fix,
      null,
      "PRBS test data must never invent a navigation fix"
    );
    assert.equal(status.subframes.length, 0);
  }
}
const generated = JSON.parse(receiver.status());
assert(acquired && tracking && loss);
assert(
  generated.channels.some((c) => c.prn === 1 && c.state === "tracking"),
  "Reacquire after the test outage"
);
assert(generated.channels[0].cn0 > 30);
assert(Math.abs(generated.channels[0].dopplerHz - 1250) < 50);
receiver.process(source.process(1575420000, 4093), sample + 100);
assert.equal(JSON.parse(receiver.status()).gaps, 1);
assert.equal(JSON.parse(receiver.status()).channels.length, 0);
receiver.free();
source.free();

const quiet = new GpsReceiver(
  JSON.stringify({
    ...options,
    prns: Array.from({length: 32}, (_, i) => i + 1),
    noncoherent: 4
  }),
  2400000,
  0,
  0
);
const noise = new GpsTestSource();
for (let at = 0; at < 2400000 * 2; at += 65536) {
  const iq = noise.process(0, 65536);
  quiet.process(iq, at);
  quiet.search(16);
}
const noiseStatus = JSON.parse(quiet.status());
assert.equal(noiseStatus.channels.length, 0);
assert.equal(noiseStatus.fix, null);
quiet.free();
noise.free();
// Exercise byte formats and a nominal rate that is not an integer kHz, using
// the same RF samples rather than bypassing acquisition/tracking with symbols.
for (const format of [1, 2]) {
  const signal = new GpsTestSource();
  const r = new GpsReceiver(JSON.stringify(options), 2399998, 0, format);
  let at = 0;
  for (let block = 0; at < 2400000 * 3; block++) {
    const count = Math.min(block % 3 ? 65536 : 17103, 2400000 * 3 - at);
    const iq = signal.process(1575420000, count);
    const converted = new Uint8Array(count * (format === 1 ? 4 : 8));
    const view = new DataView(converted.buffer);
    for (const [i, sample] of iq.entries()) {
      if (format === 1) {
        view.setInt16(i * 2, (sample - 127.5) * 256, true);
      } else {
        view.setFloat32(i * 4, (sample - 127.5) / 128, true);
      }
    }
    r.process(converted, at);
    r.search(4);
    at += count;
  }
  const batch = JSON.parse(r.status());
  assert(batch.channels.some((c) => c.prn === 1 && c.state === "tracking"));
  assert.equal(batch.fix, null);
  assert.equal(batch.channels[0].sample, at);
  assert(batch.channels[0].codeEpoch > 0);
  assert.throws(() => r.process(new Uint8Array(3), at));
  assert.throws(() => r.process(new Uint8Array(8), NaN));
  r.free();
  signal.free();
}
const badFloat = new GpsReceiver(JSON.stringify(options), 2400000, 0, 2);
const invalid = new Uint8Array(8);
new DataView(invalid.buffer).setFloat32(0, NaN, true);
assert.throws(() => badFloat.process(invalid, 0));
badFloat.free();
for (const [config, rate] of [
  [{...options, prns: [33]}, 2400000],
  [options, 1000000]
]) {
  assert.throws(() => new GpsReceiver(JSON.stringify(config), rate, 0, 0));
}
const results = {
  generated: {
    acquired,
    tracking,
    loss,
    reacquired: true,
    discontinuityReset: true,
    noiseRejected: true,
    cs16AndCf32: true,
    fractionalKilohertzRate: true,
    decoderMs,
    rfSeconds: 12,
    channels: generated.channels
  },
  recordings: []
};

async function warmStart(path, rate, config, cache, coldSeconds) {
  const now = Date.UTC(2022, 0, 1, 0, 1);
  const json = JSON.stringify(cache);
  const receiver = () => new GpsReceiver(JSON.stringify(config), rate, 0, 1);
  const stale = receiver();
  for (const ms of [-3600000, 3 * 3600000, 7 * 86400000]) {
    assert.equal(stale.restore_ephemerides(json, now + ms), 0);
  }
  const [prn, bits] = Object.entries(cache)[0];
  assert(
    bits.length === 3 && bits.every((page) => /^[0-9A-F]{75}$/.test(page))
  );
  const damaged = [...bits];
  damaged[1] =
    bits[1].slice(0, 50) +
    (bits[1][50] === "1" ? "0" : "1") +
    bits[1].slice(51);
  assert.equal(
    stale.restore_ephemerides(JSON.stringify({[prn]: damaged}), now),
    0
  );
  stale.free();

  const warm = receiver();
  const count = warm.restore_ephemerides(json, now);
  assert(count >= 4);
  const empty = JSON.parse(warm.status());
  assert.equal(empty.fix, null);
  assert.deepEqual(empty.channels, []);
  assert.deepEqual(empty.subframes, []);
  assert(empty.ephemerides.every((e) => e.cached));
  // Restart the identical recording to compare elapsed RF time to first fix.
  let at = 0;
  for await (const iq of createReadStream(path, {highWaterMark: 65536 * 4})) {
    warm.process(iq, at);
    warm.search(16);
    at += iq.length / 4;
    if (at % (rate / 2) >= 65536) {
      continue;
    }
    const batch = JSON.parse(warm.status());
    if (!batch.fix) {
      continue;
    }
    assert(at / rate < coldSeconds);
    assert(Math.abs(batch.fix.latitude - 45) < 0.001);
    assert(Math.abs(batch.fix.longitude + 93) < 0.001);
    assert(
      batch.fix.satellites.every(
        (s) =>
          batch.subframes.some((f) => f.prn === s.prn && f.parityValid) &&
          batch.ephemerides.some((e) => e.prn === s.prn && e.cached)
      )
    );
    console.log("GPS first fix (seconds of RF)", {
      coldSeconds,
      warmSeconds: at / rate,
      count
    });
    warm.free();
    return;
  }
  assert.fail("No warm fix");
}

async function recorded(path, rate, week, expectedPosition) {
  const config = {
    ...options,
    prns: Array.from({length: 32}, (_, i) => i + 1),
    dopplerMaxHz: 10000,
    maxChannels: 12,
    approximateWeek: week
  };
  const native = new GpsReceiver(JSON.stringify(config), rate, 0, 1);
  const cache = {};
  let coldSeconds;
  if (expectedPosition) {
    native.restore_ephemerides("{}", Date.UTC(2022, 0, 1));
  }
  let at = 0;
  let elapsed = 0;
  for await (const iq of createReadStream(path, {highWaterMark: 65536 * 4})) {
    const start = performance.now();
    native.process(iq, at);
    native.search(16);
    elapsed += performance.now() - start;
    at += iq.length / 4;
    if (at % (rate / 2) < 65536) {
      const report = JSON.parse(native.status());
      if (report.fix) {
        coldSeconds ??= at / rate;
      }
      for (const [prn, bits] of Object.entries(report.cacheUpdates ?? {})) {
        if (bits) {
          Object.defineProperty(cache, prn, {
            value: bits,
            configurable: true,
            enumerable: true
          });
        } else {
          Reflect.deleteProperty(cache, prn);
        }
      }
    }
  }
  const batch = JSON.parse(native.status());
  if (expectedPosition) {
    assert(batch.fix, batch.reason);
    await warmStart(path, rate, config, cache, coldSeconds);
    assert(Math.abs(batch.fix.latitude - 45) < 0.001);
    assert(Math.abs(batch.fix.longitude + 93) < 0.001);
    assert(Math.abs(batch.fix.altitudeM - 300) < 200);
    const timeError = batch.fix.gpsTow - (518400 + at / rate);
    assert(Math.abs(timeError) < 0.0001, `GPS time error ${timeError} seconds`);
  } else {
    for (const prn of [2, 11, 12, 22, 25, 31, 32]) {
      assert(
        batch.channels.some((c) => c.prn === prn),
        `Missing independent published PRN ${prn}`
      );
    }
    assert(batch.subframes.length >= 7);
    assert.equal(
      batch.fix,
      null,
      "The 15-second capture lacks complete cold-start ephemeris"
    );
  }
  results.recordings.push({
    source: expectedPosition
      ? "GPS-SDR-SIM independent 60 s RF"
      : "Daniel Estévez / Zenodo 6394603 real 15 s RF",
    rate,
    samples: at,
    decoderMs: elapsed,
    rfSeconds: at / rate,
    tracked: batch.channels.map((c) => c.prn),
    parityValidSubframes: batch.subframes.length,
    fix: batch.fix,
    reason: batch.reason
  });
  await writeFile(
    `artifacts/gps/${expectedPosition ? "simulated" : "zenodo"}-wasm-snapshot.json`,
    JSON.stringify(batch, null, 2)
  );
  native.free();
}
if (process.env.GPS_CAPTURE) {
  await recorded(process.env.GPS_CAPTURE, 4000000, 2203, false);
}
if (process.env.GPS_SIM_CAPTURE) {
  await recorded(process.env.GPS_SIM_CAPTURE, 2400000, 2190, true);
}
await writeFile(
  "artifacts/gps/wasm-results.json",
  JSON.stringify(results, null, 2)
);
console.log(
  JSON.stringify(
    {
      generated: {acquired, tracking, loss, decoderMs},
      recordings: results.recordings
    },
    null,
    2
  )
);

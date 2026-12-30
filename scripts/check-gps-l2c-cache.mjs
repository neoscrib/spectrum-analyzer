// Exercise the live restart API against a known, fixed-frequency L2C CU8
// recording. Use the recording's date and an in-memory store, never the
// browser's live cache. Report only timing and counts, not receiver position.
import assert from "node:assert/strict";
import {createReadStream} from "node:fs";
import {readFile} from "node:fs/promises";
import {loadWasm} from "./wasm-receivers.mjs";

const {GPS_L2_IQ, GPS_L2_META, GPS_L2_PRNS} = process.env;
assert(
  GPS_L2_IQ && GPS_L2_META,
  "Set GPS_L2_IQ and GPS_L2_META to the reference CU8 recording and sidecar"
);
const {global, captures} = JSON.parse(await readFile(GPS_L2_META, "utf8"));
const fs = global["core:sample_rate"];
const center = captures[0]["core:frequency"];
const start = Date.parse(captures[0]["core:datetime"]);
assert.equal(global["core:datatype"], "cu8");
assert(Number.isFinite(start));
const {GpsReceiver} = await loadWasm(process.env.GPS_WASM_MODULE || "gps_simd");
const config = {
  signal: "l2c",
  prns: GPS_L2_PRNS?.split(",").map(Number),
  dopplerMaxHz: 5000,
  dopplerStepHz: 25,
  coherentMs: 20,
  noncoherent: 1,
  maxChannels: 16,
  approximateWeek: Math.floor((start - Date.UTC(1980, 0, 6)) / 604800000)
};
const receiver = () =>
  new GpsReceiver(JSON.stringify(config), fs, 1227600000 - center, 0);
const pages = {};
async function pass(warm, now) {
  const rx = receiver();
  try {
    const restored = rx.restore_ephemerides(JSON.stringify(pages), now);
    assert.equal(restored, Object.keys(pages).length);
    const initial = JSON.parse(rx.status());
    assert.equal(initial.fix, null);
    assert.equal(initial.channels.length + initial.subframes.length, 0);
    assert(initial.ephemerides.every((e) => e.cached && e.cnav));
    let sample = 0;
    let next = 0;
    for await (const iq of createReadStream(GPS_L2_IQ, {
      highWaterMark: 131072
    })) {
      sample += rx.process(iq, sample);
      rx.search(16);
      if (sample < next) {
        continue;
      }
      next += fs / 4;
      const state = JSON.parse(rx.status());
      if (!warm) {
        for (const [prn, entry] of Object.entries(state.cacheUpdates ?? {})) {
          if (entry) {
            assert(
              [3, 4].includes(entry.length) &&
                entry.every((p) => /^[0-9A-F]{75}$/.test(p))
            );
            Object.defineProperty(pages, prn, {
              value: entry,
              configurable: true,
              enumerable: true
            });
          } else {
            Reflect.deleteProperty(pages, prn);
          }
        }
      }
      if (!state.fix) {
        continue;
      }
      const used = state.fix.satellites;
      assert(used.length >= 4);
      for (const {prn} of used) {
        assert(
          state.subframes.some(
            (f) => f.prn === prn && f.cnav?.crcValid && f.cnav.consistent
          )
        );
        assert(
          state.ephemerides.some((e) => e.prn === prn && e.cached === warm)
        );
      }
      return sample / fs;
    }
    assert.fail("Expected a standalone L2 fix");
  } finally {
    rx.free();
  }
}
const cold = await pass(false, start);
const restart = start + cold * 1000;
const stale = receiver();
assert.equal(
  stale.restore_ephemerides(JSON.stringify(pages), restart + 7 * 86400000),
  0
);
stale.free();
const warm = await pass(true, restart);
console.log("L2C first fix (seconds of RF)", {
  cold,
  warm,
  orbits: Object.keys(pages).length
});
assert(warm < cold);

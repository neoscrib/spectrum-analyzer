// Exercise the actual transfer API with controlled reply timing. The browser
// tests cover real worker isolation, code sharing and paced input separately.
import assert from "node:assert/strict";
import {loadWasm} from "./wasm-receivers.mjs";

// GPS week 2060. Synthetic parity-valid LNAV at TOW 86400 and the G01
// GNSSTk CNAV test vector used by wasm/src/gps/cnav.rs.
const now = Date.UTC(2019, 6, 1, 0, 1);
const lnav = [
  "8B0000487082131FCFFFF07FFFFFD6000000A7FFFFFD6000000A7FFAB9E4000000000000000",
  "8B000048708420400000000000000000000000000000000000000000286C080000BFAB9FFDC",
  "8B0000487086329FFFFFF580000029FFFFFF580000029FFFFFF580000029FFFFFF580000029"
];
const cnav = [
  "8B04A1C2110184240099007726DFFD06C2B03800727D755854B824E9119076616618606303A",
  "8B04B1C220993694994A49F20ED4609DA079400F6015DFF0224015EEE02E43FF20E7C9CE3FE",
  "8B05E1C230246CF265F190CBFFA6E8000C0FFA7E501BA0E10502FFFE2805FFF80C142A67D56"
];

for (const name of ["gps", "gps_simd"]) {
  const {GpsReceiver, GpsTestSource, GpsSearch} = await loadWasm(name);
  const fs = 2400000;
  const size = 65536;
  const center = 1575420000 - 30000;
  for (const signal of ["l1", "l2c"]) {
    const l2 = signal === "l2c";
    const config = JSON.stringify({
      signal,
      approximateWeek: 2060,
      prns: [6, 8, 1, 5, 7],
      dopplerMaxHz: 500,
      ...(l2 && {coherentMs: 20, noncoherent: 1, dopplerStepHz: 25})
    });
    // PRN 9 is unselected. The other band also includes a corrupt LNAV
    // page or a CNAV message attributed to the wrong satellite.
    const l1Cache = JSON.stringify({
      8: lnav,
      7: lnav,
      9: lnav,
      ...(l2 && {1: lnav, 6: ["F".repeat(75), ...lnav.slice(1)]})
    });
    const l2Cache = JSON.stringify({1: cnav, ...(!l2 && {5: cnav})});
    const [current, other] = l2 ? [l2Cache, l1Cache] : [l1Cache, l2Cache];
    const priority = l2 ? [1, 8, 7] : [8, 7, 1];
    const rx = new GpsReceiver(config, fs, 0, 0);
    const worker = new GpsSearch(config, fs);
    assert.equal(rx.restore_ephemerides(current, now, other), l2 ? 1 : 2);
    const state = JSON.parse(rx.status());
    assert.deepEqual(state.acquisition.priorityPrns, priority);
    assert.deepEqual(
      state.ephemerides.map((e) => e.prn),
      l2 ? [1] : [7, 8]
    );
    assert.equal(state.cacheUpdates, undefined);
    assert.equal(state.fix, null);
    const quiet = new Uint8Array(size * 2).fill(128);
    rx.process(quiet, 0);
    rx.process(quiet, size);
    // Exercise the actual worker requests, including the uncached tail.
    for (const prn of [...priority, 6, 5]) {
      const dwell = rx.search_window();
      assert.equal(rx.search_prn(), prn);
      worker.begin(prn, size * 2, undefined, dwell);
      let result;
      for (let i = 0; i < state.acquisition.bins; i++) {
        result = worker.step();
      }
      assert.equal(JSON.parse(result).accepted, false);
      assert.equal(rx.search_progress(state.acquisition.bins, result), false);
    }
    rx.cancel_remote();
    rx.search(1);
    assert.equal(rx.search_prn(), priority[0], "fallback rotation wraps");
    worker.free();
    rx.free();

    for (const age of [0, 86400000]) {
      const hints = new GpsReceiver(config, fs, 0, 0);
      assert.equal(hints.restore_ephemerides("{}", now + age, other), 0);
      const status = JSON.parse(hints.status());
      assert.deepEqual(status.ephemerides, []);
      assert.equal(status.cacheUpdates, undefined);
      const expectedPrns = () => {
        if (age) {
          return undefined;
        }
        if (l2) {
          return [8, 1, 7];
        }
        return [1];
      };
      assert.deepEqual(status.acquisition.priorityPrns, expectedPrns());
      hints.free();
    }
  }
  const options = JSON.stringify({
    prns: [1],
    dopplerMaxHz: 3000,
    noncoherent: 16
  });
  function setup() {
    const receiver = new GpsReceiver(options, fs, 30000, 0);
    const source = new GpsTestSource();
    const search = new GpsSearch(options, fs);
    let at = 2 ** 32 - size;
    const status = () => JSON.parse(receiver.status());
    function advance(blocks = 1, skip = 0) {
      at += skip;
      for (let i = 0; i < blocks; i++) {
        const data = source.process(center, size);
        at += receiver.process(data, at);
      }
    }
    function evaluate(check) {
      const dwell = receiver.search_window();
      assert.equal(dwell.length, 2 * 2400 * 16);
      assert.equal(receiver.search_prn(), 1);
      assert.equal(receiver.verify_hz() !== undefined, check);
      search.begin(1, at, receiver.verify_hz(), dwell);
      let result;
      for (let i = 1; !result; i++) {
        assert(i <= 13);
        result = search.step();
        if (!result) {
          assert(receiver.search_progress(1));
        }
      }
      assert(JSON.parse(result).accepted);
      return result;
    }
    advance();
    const first = evaluate(false);
    assert.equal(receiver.search_progress(1, first), false);
    assert.equal(
      receiver.search_window(),
      undefined,
      "Verification must use independent samples"
    );
    assert.equal(status().channels.length, 0);
    advance();
    const verification = evaluate(true);
    function dispose() {
      receiver.free();
      search.free();
      source.free();
    }
    return {advance, receiver, status, verification, evaluate, dispose};
  }
  let timely;
  for (const delay of [0, 1, 2]) {
    const {advance, receiver, status, verification, dispose} = setup();
    advance(delay);
    assert.equal(receiver.search_progress(1, verification), false);
    assert.equal(status().channels[0].sample, status().sample);
    advance(36 - delay);
    const state = status();
    assert.equal(state.channels[0].state, "tracking");
    assert.equal(receiver.search_window(), undefined);
    assert.equal(state.gaps, 0);
    timely ??= state.channels;
    assert.deepEqual(
      state.channels,
      timely,
      "Recover every sample between verification and admission"
    );
    dispose();
  }
  {
    const {advance, receiver, status, verification, evaluate, dispose} =
      setup();
    advance(3);
    receiver.search_progress(1, verification);
    assert.equal(status().channels.length, 0);
    assert.equal(
      JSON.parse(receiver.diagnostics()).searches.at(-1).event,
      "verification-expired"
    );
    const retry = evaluate(true);
    advance();
    receiver.search_progress(1, retry);
    advance(35);
    assert.equal(status().channels[0].state, "tracking");
    dispose();
  }
  {
    const {advance, receiver, status, verification, dispose} = setup();
    advance(1, 1);
    assert.equal(receiver.search_progress(1, verification), false);
    assert.equal(status().channels.length, 0);
    assert.equal(status().gaps, 1);
    receiver.cancel_remote();
    for (let i = 0; i < 40; i++) {
      advance();
      receiver.search(4);
    }
    assert.equal(status().channels[0].state, "tracking");
    dispose();
  }
  console.log(
    name,
    "cache priority, independent search, delayed verification, expiry, discontinuity and fallback passed"
  );
}

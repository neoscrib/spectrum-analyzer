// Exercise the actual transfer API with controlled reply timing. The browser
// tests cover real worker isolation, code sharing and paced input separately.
import assert from "node:assert/strict";
import { loadWasm } from "./wasm-receivers.mjs";

for (const name of ["gps", "gps_simd"]) {
  const { GpsReceiver, GpsTestSource, GpsSearch } = await loadWasm(name);
  const fs = 2400000,
    size = 65536,
    center = 1575420000 - 30000;
  const options = JSON.stringify({
    prns: [1],
    dopplerMaxHz: 3000,
    noncoherent: 16,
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
        if (!result) assert(receiver.search_progress(1));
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
      "Verification must use independent samples",
    );
    assert.equal(status().channels.length, 0);
    advance();
    const verification = evaluate(true);
    function dispose() {
      receiver.free();
      search.free();
      source.free();
    }
    return { advance, receiver, status, verification, evaluate, dispose };
  }
  let timely;
  for (const delay of [0, 1, 2]) {
    const { advance, receiver, status, verification, dispose } = setup();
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
      "Recover every sample between verification and admission",
    );
    dispose();
  }
  {
    const { advance, receiver, status, verification, evaluate, dispose } =
      setup();
    advance(3);
    receiver.search_progress(1, verification);
    assert.equal(status().channels.length, 0);
    assert.equal(
      JSON.parse(receiver.diagnostics()).searches.at(-1).event,
      "verification-expired",
    );
    const retry = evaluate(true);
    advance();
    receiver.search_progress(1, retry);
    advance(35);
    assert.equal(status().channels[0].state, "tracking");
    dispose();
  }
  {
    const { advance, receiver, status, verification, dispose } = setup();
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
    "independent search, delayed verification, expiry, discontinuity and fallback passed",
  );
}

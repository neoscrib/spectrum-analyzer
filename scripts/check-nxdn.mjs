import assert from "node:assert/strict";
import {loadWasm} from "./wasm-receivers.mjs";

const {Channelizer} = await loadWasm("dsp_core");
const {NxdnReceiver, NxdnTestSource} = await loadWasm("nxdn");
const {DmrVocoder} = await loadWasm("dmr_voice");
const signal = new NxdnTestSource(63);
const front = new Channelizer(100000, 3100, 1201, 50);
const receiver = new NxdnReceiver();
const voice = new DmrVocoder();
try {
  let frames = 0;
  let privateFrames = 0;
  let samples = 0;
  let facch = 0;
  // Nonintegral numbers of symbols and a 300 Hz tuning offset.
  for (let sample = 0; sample < 4.55 * 2400000; sample += 65537) {
    const baseband = front.process(signal.process(438399700, 65537));
    const data = receiver.process(baseband);
    if (!data) {
      continue;
    }
    for (const frame of JSON.parse(data)) {
      assert.equal(frame.ran, 63);
      frames++;
      facch += frame.facch;
      assert.equal(frame.errors, 0);
      if (frame.header?.private) {
        privateFrames++;
        assert.equal(frame.voice.length, 0);
      }
      if (frame.voice.length) {
        assert.equal(frame.header.target, 42);
        samples += voice.decode_slots(frame.voice).length;
      }
    }
  }
  assert.deepEqual(
    {frames, privateFrames, facch, samples, concealed: voice.concealed},
    {frames: 48, privateFrames: 15, facch: 12, samples: 17920, concealed: 0}
  );
  console.log("NXDN48 reception, FACCH1, clear audio and privacy gate passed.");
} finally {
  voice.free();
  receiver.free();
  front.free();
  signal.free();
}

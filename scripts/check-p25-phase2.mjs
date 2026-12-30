import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdir, readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {receiverModule} from "./wasm-receivers.mjs";

await mkdir("artifacts", {recursive: true});
const fixture = resolve("artifacts/p25-phase2.cu8");
execFileSync(
  `${process.env.HOME}/.cargo/bin/cargo`,
  [
    "test",
    "--release",
    "--manifest-path",
    "wasm/Cargo.toml",
    "--no-default-features",
    "--features",
    "p25",
    "phase2_control_and_two_slots_decode_from_chunked_wideband_iq"
  ],
  {env: {...process.env, P25_PHASE2_FIXTURE: fixture}, stdio: "pipe"}
);
const iq = new Uint8Array(await readFile(fixture));
const {Receiver} = await receiverModule("p25");
for (const muted of [false, true]) {
  const receiver = new Receiver(852400000, 853075000, 2400000);
  const enabled = new Uint8Array(65536).fill(1);
  if (muted) {
    enabled[6620] = 0;
  }
  receiver.set_enabled(enabled);
  const streams = new Map();
  const audio = new Map();
  for (let i = 0; i < iq.length; i += 65534) {
    receiver.process(iq.subarray(i, i + 65534));
    const descriptors = JSON.parse(receiver.take_audio_chunks());
    const pcm = receiver.take_audio();
    for (const c of descriptors) {
      assert.equal(c.frequency, 852750000);
      const old = streams.get(c.id);
      if (old) {
        assert.equal(c.start, old.start + old.length);
      }
      streams.set(c.id, c);
      const samples = audio.get(c.talkgroup) ?? [];
      samples.push(...pcm.subarray(c.offset, c.offset + c.length));
      audio.set(c.talkgroup, samples);
    }
  }
  const calls = JSON.parse(receiver.activity());
  assert.deepEqual(
    calls.map((c) => c.slot),
    [1, 2]
  );
  assert(calls.every((c) => c.phase2 && !c.unsupported));
  assert.equal(streams.size, muted ? 1 : 2);
  assert.equal(audio.has(6620), !muted);
  for (const [tg, samples] of audio) {
    assert(samples.length > 8000);
    const power = (hz) => {
      let re = 0;
      let im = 0;
      samples.forEach((s, n) => {
        re += s * Math.cos((2 * Math.PI * hz * n) / 8000);
        im += s * Math.sin((2 * Math.PI * hz * n) / 8000);
      });
      return re * re + im * im;
    };
    assert(power(tg === 6620 ? 1000 : 1500) > power(2500) * 100);
  }
  receiver.free();
}
console.log(
  "Phase II WASM: automatic grants, both slots, AMBE+2 tones, continuous timestamps and independent mute passed."
);

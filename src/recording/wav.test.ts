import {expect, it} from "vitest";
import {AudioTimeline, pcm16, wavHeader} from "./wav";
import type {DecoderEvent} from "../types";

it("writes signed PCM, clips safely and publishes the final RIFF sizes", () => {
  const data = pcm16(new Float32Array([-3, -0.5, 0, 0.5, 3, NaN]));
  expect([...new Int16Array(data)]).toEqual([
    -32768, -16384, 0, 16384, 32767, 0
  ]);
  const wave = new DataView(wavHeader(data.byteLength).buffer);
  expect(wave.getUint32(4, true)).toBe(48);
  expect(wave.getUint32(40, true)).toBe(12);
  expect(wave.getUint32(28, true)).toBe(192000);
  expect(() => wavHeader(2 ** 32)).toThrow(/RIFF size/i);
});
it("places late calls together, preserves gaps and drains the pending digital tail once", () => {
  const blocks: Int16Array[] = [];
  const mixer = new AudioTimeline(2400000, true, 0, (bytes) =>
    blocks.push(new Int16Array(bytes))
  );
  const event: DecoderEvent = {
    type: "audio",
    sampleRate: 48000,
    channels: 2,
    firstSample: 0,
    samples: new Float32Array([0.25, -0.25]),
    p25: {
      talkgroup: 1,
      id: 1,
      frequency: 853e6,
      startFrame: 90000,
      captureFrame: 90018,
      concealedFrames: 0
    }
  };
  mixer.push({events: [], samples: 500});
  mixer.push({events: [event, event], samples: 500});
  expect(blocks).toHaveLength(0);
  mixer.flush();
  mixer.flush();
  expect(blocks).toHaveLength(1);
  expect(blocks[0]).toHaveLength(40);
  expect(Array.from(blocks[0]!.slice(0, 7))).toEqual([
    0, 0, 0, 0, 16384, -16384, 0
  ]);
});
it("times out at the RF duration even if a digital channel is quiet", () => {
  let total = 0;
  const mixer = new AudioTimeline(
    2400000,
    true,
    2,
    (bytes) => (total += bytes.byteLength)
  );
  for (let n = 0; n < 200; n++) {
    mixer.push({samples: 24000, events: []});
  }
  expect(total).toEqual(384000);
});

it("places simultaneous NXDN receiver audio at the shared RF time in a recording", () => {
  const blocks: Int16Array[] = [];
  const mixer = new AudioTimeline(2400000, true, 0, (bytes) =>
    blocks.push(new Int16Array(bytes))
  );
  const voice = (lane: number): DecoderEvent => ({
    type: "audio",
    sampleRate: 48000,
    channels: 2,
    firstSample: 0,
    samples: new Float32Array([0.25, -0.25]),
    nxdn: {
      dmrSlot: lane,
      group: true,
      id: lane,
      talkgroup: 42,
      frequency: 438500000 + lane * 12500,
      startFrame: 9600,
      captureFrame: 10560,
      concealedFrames: 0
    }
  });
  mixer.push({samples: 96000, events: [voice(1), voice(2)]});
  mixer.flush();
  expect(blocks[0]?.length).toBe(3840);
  expect(Array.from(blocks[0]?.slice(1918, 1924) ?? [])).toEqual([
    0, 0, 16384, -16384, 0, 0
  ]);
});

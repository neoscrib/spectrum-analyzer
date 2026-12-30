import {expect, it} from "vitest";
import {monoAudio, inspectAudioWav} from "./wav";

it("downmixes stereo 16-bit PCM and rejects malformed headers", async () => {
  const data = Int16Array.of(16384, -16384, -32768, -32768);
  expect([
    ...monoAudio(data.buffer, {
      rate: 48000,
      channels: 2,
      bits: 16,
      floating: false,
      offset: 0,
      length: 8,
      stride: 4
    })
  ]).toEqual([0, -1]);
  await expect(
    inspectAudioWav(new Blob([new Uint8Array(128)]))
  ).rejects.toThrow("WAV");
});

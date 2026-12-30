import {expect, it} from "vitest";
import {voicePcm} from "./voice-pcm";

it("interpolates across contiguous bursts in stereo and starts fresh after a gap", () => {
  const {samples, previous} = voicePcm(Float32Array.of(0.6), 0);
  expect(samples.length).toBe(12);
  expect(samples[0]).toBeCloseTo(0.1);
  expect(samples[0]).toBe(samples[1]);
  expect(samples.at(-1)).toBe(previous);
  expect(voicePcm(Float32Array.of(1)).samples.every((v) => v === 1)).toBe(true);
});

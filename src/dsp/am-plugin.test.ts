import {it, expect} from "vitest";
import {decodeExample} from "../test/decoder";

it("demodulates the generated AM carrier to audible stereo PCM", async () => {
  const events = await decodeExample("am", 4);
  const pcm = events.find((event) => event.type === "audio");
  expect(pcm?.sampleRate).toBe(48000);
  expect(pcm?.channels).toBe(2);
  expect(pcm?.samples.some((s) => Math.abs(s) > 0.001)).toBe(true);
});

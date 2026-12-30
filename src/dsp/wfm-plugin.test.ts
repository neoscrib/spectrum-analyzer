import {it, expect} from "vitest";
import {decodeExample} from "../test/decoder";

it("plays the generated broadcast through the shared channelizer", async () => {
  const events = await decodeExample("wfm", 4);
  const pcm = events.find((event) => event.type === "audio");
  expect(pcm?.sampleRate).toBe(48000);
  expect(pcm?.channels).toBe(2);
  expect(pcm?.samples.some((s) => Math.abs(s) > 0.001)).toBe(true);
});

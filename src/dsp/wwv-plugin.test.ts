import {it, expect} from "vitest";
import {decodeExample} from "../test/decoder";

it("delivers WWV audio and time-code status from the same samples", async () => {
  const events = await decodeExample("wwv", 6);
  const pcm = events.find((event) => event.type === "audio");
  expect(pcm?.sampleRate).toBe(48000);
  expect(pcm?.channels).toBe(2);
  expect(pcm?.samples.some((s) => Math.abs(s) > 0.001)).toBe(true);
  expect(events.some((e) => e.type === "timecode")).toBe(true);
});

import {expect, it} from "vitest";
import {sameFixture} from "./fixtures";

it("generates a 1050 Hz NOAA attention signal at the requested audio rate", () => {
  const rate = 12000;
  const audio = sameFixture(rate, [], {
    prefixSeconds: 0,
    attention: "noaa1050",
    eom: false
  });
  const firstSecond = audio.slice(0, rate);
  const rising = firstSecond.filter(
    (sample, i) => sample > 0 && (firstSecond[i - 1] ?? 0) <= 0
  );
  expect(Math.abs(rising.length - 1050)).toBeLessThanOrEqual(1);
  expect(audio.slice(-rate).every((sample) => sample === 0)).toBe(true);
});

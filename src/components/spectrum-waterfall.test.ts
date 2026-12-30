import {expect, it} from "vitest";
import {accumulate} from "./spectrum-waterfall";

it("averages a falling trace while preserving peak hold until the FFT size changes", () => {
  const first = Float32Array.of(-50, -20);
  const history = accumulate(first, null);
  first.fill(-100);
  const next = accumulate(first, history);
  expect([...next.peaks]).toEqual([-50, -20]);
  expect(next.average[1]).toBeCloseTo(-56);
  expect([...accumulate(Float32Array.of(-90), next).peaks]).toEqual([-90]);
});

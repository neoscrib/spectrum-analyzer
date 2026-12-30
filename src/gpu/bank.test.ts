import {expect, it} from "vitest";
import {cicTaps} from "./bank";

it("normalizes the three-stage decimator and preserves its symmetric delay", () => {
  const weights = cicTaps();
  expect(weights).toHaveLength(73);
  expect(weights.reduce((sum, w) => sum + w, 0)).toBeCloseTo(1, 6);
  expect(weights).toEqual(weights.toReversed());
});

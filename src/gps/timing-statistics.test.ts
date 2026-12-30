import {expect, it} from "vitest";
import {consensus} from "./timing-statistics";

it("requires a majority of independent clock estimates", () => {
  const pair = (excessMs: number, i: number) => ({
    prn: i + 1,
    before: {sample: 0, tow: 1000},
    after: {sample: 1, tow: 1001},
    excessMs
  });
  expect(consensus([2].map(pair))).toBeUndefined();
  expect(consensus([2, 2.1, 8, 9].map(pair))).toBeUndefined();
  expect(consensus([2.1, 8, 2].map(pair))).toBeCloseTo(2.05);
});

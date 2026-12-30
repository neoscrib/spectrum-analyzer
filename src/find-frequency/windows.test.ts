import {required} from "../required.ts";
import {it, expect} from "vitest";
import {
  normalizeRanges,
  planWindows,
  validFrequency,
  orderWindows,
  confirmationCenters
} from "./model";
import {rate, resolution} from "./search.fixture";

it("covers tuning/DC holes including tiny ranges, disjoint banks, and receiver limits with overlap", () => {
  for (const range of [
    [24e6, 24.2e6],
    [1765.8e6, 1766e6],
    [433919e3, 433921e3],
    [433e6, 450e6]
  ] as const) {
    const r = {low: range[0], high: range[1]};
    const centers = planWindows([r], rate, [[24e6, 1766e6]]);
    for (let i = 0; i <= 200; i++) {
      const hz = r.low + ((r.high - r.low) * i) / 200;
      expect(
        centers.some((center) =>
          validFrequency(hz, {center, usableRate: rate})
        ),
        `${hz}`
      ).toBe(true);
    }
  }
  expect(() =>
    normalizeRanges([{low: 0, high: 100}], [[24e6, 1766e6]])
  ).toThrow(/supported/);
  expect(
    normalizeRanges(
      [
        {low: 30e6, high: 31e6},
        {low: 30.5e6, high: 32e6}
      ],
      [[24e6, 1766e6]]
    )
  ).toEqual([{low: 30e6, high: 32e6}]);
  expect(
    planWindows([{low: 24e6, high: 1766e6}], rate, [[24e6, 1766e6]]).length
  ).toBeGreaterThan(2000);
  expect(new Set(orderWindows([1, 2, 3, 4], 0, () => 0.2))).toHaveLength(4);
  expect(orderWindows([1, 2, 3, 4], 0, () => 0.2)).not.toEqual(
    orderWindows([1, 2, 3, 4], 1, () => 0.2)
  );
});

it("can verify distinct tuner offsets at both receiver tuning limits", () => {
  const limits: [number, number][] = [[24e6, 1766e6]];
  for (const hz of [24e6, 24.01e6, 100e6, 1765.99e6, 1766e6]) {
    const centers = confirmationCenters(hz, rate, resolution, limits);
    expect(centers).toHaveLength(2);
    expect(Math.abs(centers[0]! - required(centers[1]))).toBeGreaterThanOrEqual(
      4 * resolution
    );
    expect(
      centers.every(
        (center) =>
          center >= 24e6 &&
          center <= 1766e6 &&
          validFrequency(hz, {center, usableRate: rate})
      )
    ).toBe(true);
  }
});

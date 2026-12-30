import {expect, it} from "vitest";
import {dimensions} from "./gps";

it("rejects invalid and unsupported GPS transform sizes before factoring", () => {
  const [x, y] = dimensions(2400);
  expect(x * y).toBe(2400);
  for (const bad of [0, -1, Infinity, 11]) {
    expect(() => dimensions(bad)).toThrow(/GPS FFT/);
  }
});

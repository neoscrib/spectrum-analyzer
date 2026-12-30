import {expect, it} from "vitest";
import {mixerWeights} from "./filter";

it("packs complex filter weights with opposite phases for opposite tuning offsets", () => {
  const weights = mixerWeights([600000, -600000], Float32Array.of(1, 0.5));
  expect(weights).toHaveLength(8);
  expect(weights[2]).toBeCloseTo(0);
  expect(weights[3]).toBeCloseTo(-0.5);
  expect(weights[7]).toBeCloseTo(0.5);
});

import {expect, it} from "vitest";
import {iqStride, iqValue} from "./input";

it("keeps sample stride and signed normalization consistent across replay formats", () => {
  expect((["cu8", "cs16", "cf32"] as const).map((v) => iqStride(v))).toEqual([
    2, 4, 8
  ]);
  const data = new DataView(new ArrayBuffer(8));
  data.setInt16(2, -32768, true);
  data.setFloat32(4, 0.75, true);
  expect(iqValue(data, 1, "cs16")).toBe(-1);
  expect(iqValue(data, 1, "cf32")).toBe(0.75);
});

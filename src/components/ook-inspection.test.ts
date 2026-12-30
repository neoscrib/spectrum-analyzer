import {expect, it} from "vitest";
import {overlaps} from "./ook-inspection";

it("does not highlight a bit adjoining the selected byte", () => {
  const byte = {firstBit: 8, endBit: 16};
  expect(overlaps(byte, 0, 8)).toBe(false);
  expect(overlaps(byte, 7, 9)).toBe(true);
  expect(overlaps(byte, 16, 17)).toBe(false);
  expect(overlaps(null, 8, 16)).toBe(false);
});

import {expect, it} from "vitest";
import {alignedBytes} from "./compute";

it("validates allocation sizes after alignment and refuses negative lengths", () => {
  expect(alignedBytes(7, 8)).toBe(8);
  for (const n of [-4, 0, 7.2, 9, NaN]) {
    expect(() => alignedBytes(n, 8)).toThrow("buffer size");
  }
});

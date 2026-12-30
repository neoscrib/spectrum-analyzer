import {expect, it} from "vitest";
import {mhz, fmt} from "./dmr-format";

it("preserves six decimal places for channel comparisons and distinguishes missing measurements", () => {
  expect(mhz(461175000)).toBe("461.175000");
  expect(fmt(undefined, " m")).toBe("—");
  expect(fmt(0, " m")).toBe("0.0 m");
});

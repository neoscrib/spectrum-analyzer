import {expect, it} from "vitest";
import {formatAisNumber} from "./ais-format";

it("keeps missing AIS readings distinct from zero", () => {
  expect(formatAisNumber(null)).toBe("—");
  expect(formatAisNumber(0)).toBe("0");
  expect(formatAisNumber(12.34)).toBe((12.3).toLocaleString());
});

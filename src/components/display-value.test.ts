import {expect, it} from "vitest";
import {displayValue} from "./display-value";

it("keeps raw text unquoted and renders structured fields without losing zeros", () => {
  expect(displayValue("001")).toBe("001");
  expect(displayValue({a: 0})).toBe('{"a":0}');
  expect(displayValue(undefined)).toBe("—");
});

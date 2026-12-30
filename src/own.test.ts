import {expect, it} from "vitest";

import {own} from "./own";

it("ignores inherited properties while preserving falsey own values", () => {
  const dictionary: Record<string, number> = {value: 0};
  expect(own(dictionary, "toString")).toBeUndefined();
  expect(own(dictionary, "value")).toBe(0);
});

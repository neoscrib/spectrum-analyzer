import {expect, it} from "vitest";
import {required} from "./required";

it("accepts zero and other defined values without coercion", () => {
  expect(required(0)).toBe(0);
  expect(required(false)).toBe(false);
});

it("identifies a missing entry at the point of lookup", () => {
  expect(() => required(undefined, "control channel")).toThrow(
    "Missing required control channel"
  );
});

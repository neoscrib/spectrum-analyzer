import {expect, it} from "vitest";
import {size} from "./recording-size";

it("uses decimal megabytes for capture size", () => {
  expect(size(4800000)).toBe("4.8 MB");
  expect(size(64 * 1024 * 1024)).toBe("67.1 MB");
});

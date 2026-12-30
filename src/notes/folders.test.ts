import {expect, it} from "vitest";
import {ancestors, within, folderPath} from "./folders";

it("distinguishes folder paths from partial name matches and rejects traversal", () => {
  const path = folderPath(" Weather / Satellites / M2 ");
  expect(ancestors(path)).toEqual(["Weather", "Weather/Satellites", path]);
  expect(within(path, "Weather/Sat")).toBe(false);
  expect(() => folderPath("Weather/../P25")).toThrow(/folder name/);
});

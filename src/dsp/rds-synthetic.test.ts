import {expect, it} from "vitest";
import {rdsTestGroups, RDS_TEST_PS, RDS_TEST_PI} from "./rds-synthetic";

it("assembles the station name from all four group 0 segments", () => {
  const groups = rdsTestGroups()
    .filter((g) => g[1]! >> 12 === 0)
    .slice(0, 4);
  const text = groups
    .map((g) => String.fromCharCode(g[3]! >> 8, g[3]! & 255))
    .join("");
  expect(text).toBe(RDS_TEST_PS);
  expect(groups.every((g) => g[0] === RDS_TEST_PI)).toBe(true);
});

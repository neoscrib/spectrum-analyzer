import {expect, it} from "vitest";
import {encodeWwvMinute, WWV_TEST_EPOCH} from "./wwv-fixture";

it("places minute synchronization and position marks independently of the machine clock", () => {
  const code = encodeWwvMinute(WWV_TEST_EPOCH);
  expect(code).toHaveLength(60);
  expect(code[0]).toBe(-1);
  expect(code.flatMap((v, i) => (v === 2 ? [i] : []))).toEqual([
    9, 19, 29, 39, 49, 59
  ]);
  expect(code).not.toEqual(encodeWwvMinute(WWV_TEST_EPOCH + 60000));
});

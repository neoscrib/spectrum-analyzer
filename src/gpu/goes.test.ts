import {expect, it} from "vitest";
import {packRows} from "./goes";

it("keeps black scanlines distinct from missing rows when reusing GPU staging memory", () => {
  const packed = new Uint32Array(9).fill(42);
  packRows(
    packed,
    {
      width: 3,
      rows: new Map([
        [4, Uint8Array.of(0, 0, 0)],
        [6, Uint8Array.of(1, 2, 3)]
      ])
    },
    4,
    3,
    9,
    3
  );
  expect([...packed.subarray(0, 5)]).toEqual([2, 3, 9, 1, 0]);
  expect(packed[5]).toBe(0);
  expect(packed[7]).toBe(1);
  expect(packed[8]).toBe(0x030201);
});

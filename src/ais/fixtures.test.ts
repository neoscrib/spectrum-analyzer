import {expect, it} from "vitest";
import {crcX25} from "./fixtures";

it("uses the X.25 check value and includes the final complement", () => {
  const vector = new TextEncoder().encode("123456789");
  expect(crcX25(vector)).toBe(0x906e);
  expect(crcX25(new Uint8Array())).toBe(0);
});

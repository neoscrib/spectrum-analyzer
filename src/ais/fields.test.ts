import {expect, it} from "vitest";
import {Reader} from "./fields";

it("reads signed fields across byte boundaries and rejects truncated fields", () => {
  const r = new Reader(Uint8Array.of(0x07, 0xe0), 11);
  expect(r.u(5, 6)).toBe(63);
  expect(r.s(5, 6)).toBe(-1);
  expect(() => r.u(5, 7)).toThrow("Truncated");
});

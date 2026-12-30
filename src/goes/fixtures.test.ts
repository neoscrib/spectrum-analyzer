import {expect, it} from "vitest";
import {multiplex} from "./fixtures";

it("points to the first new space packet after a continuation across an M_PDU boundary", () => {
  const payload = Array<number>(900).fill(5);
  const [first, next] = multiplex([payload, [9, 10]], 0xffff);
  expect(first?.slice(2, 5)).toEqual(Uint8Array.of(0, 255, 255));
  expect(next?.slice(2, 5)).toEqual(Uint8Array.of(1, 0, 0));
  expect(next?.slice(6, 8)).toEqual(Uint8Array.of(0, 16));
  expect(next?.slice(24, 26)).toEqual(Uint8Array.of(9, 10));
});

import {expect, it} from "vitest";
import {KNOWN_FRAMES, crc} from "./fixtures";
import {required} from "../required";

it("recognizes published Mode S parity and rejects a single inverted bit", () => {
  const frame = Uint8Array.from(Buffer.from(KNOWN_FRAMES[0], "hex"));
  expect(crc(frame)).toBe(0);
  frame[0] = required(frame[0]) ^ 1;
  expect(crc(frame)).not.toBe(0);
  expect(() => crc(new Uint8Array(2))).toThrow(/three bytes/);
});

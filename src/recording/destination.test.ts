import {expect, it} from "vitest";
import {byteRate, noteFolder} from "./destination";

it("computes IQ data rate from the receiver format and audio from its own clock", () => {
  expect(byteRate("iq", 2000000, "cf32")).toBe(16000000);
  expect(byteRate("wav", 2000000, "cf32")).toBe(192000);
  expect(noteFolder(" A / B ")).toBe("A/B");
  expect(() => noteFolder("../A")).toThrow(/folder name/);
});

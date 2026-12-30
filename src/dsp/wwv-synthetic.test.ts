import {expect, it} from "vitest";
import {WwvTestSignal} from "./wwv-synthetic";

it("keeps wwv IQ continuous when a transfer splits mid-symbol or tone", () => {
  const signal = new WwvTestSignal();
  const center = 25050000;
  const first = signal.process(center, 503);
  const second = signal.process(center, 1546);
  const expected = new WwvTestSignal().process(center, 2049);
  expect([...first, ...second]).toEqual([...expected]);
  expect(new Set(expected).size).toBeGreaterThan(1);
});

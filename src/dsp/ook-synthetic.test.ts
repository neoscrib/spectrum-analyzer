import {expect, it} from "vitest";
import {OokTestSignal} from "./ook-synthetic";

it("keeps ook IQ continuous when a transfer splits mid-symbol or tone", () => {
  const signal = new OokTestSignal();
  const center = 433750000;
  const first = signal.process(center, 503);
  const second = signal.process(center, 1546);
  const expected = new OokTestSignal().process(center, 2049);
  expect([...first, ...second]).toEqual([...expected]);
  expect(new Set(expected).size).toBeGreaterThan(1);
});

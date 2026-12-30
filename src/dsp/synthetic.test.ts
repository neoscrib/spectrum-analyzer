import {expect, it} from "vitest";
import {TestSignal} from "./synthetic";

it("keeps broadcast FM IQ continuous when a transfer splits mid-symbol or tone", () => {
  const signal = new TestSignal();
  const center = 100000000;
  const first = signal.process(center, 503);
  const second = signal.process(center, 1546);
  const expected = new TestSignal().process(center, 2049);
  expect([...first, ...second]).toEqual([...expected]);
  expect(new Set(expected).size).toBeGreaterThan(1);
});

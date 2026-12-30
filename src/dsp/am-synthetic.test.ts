import {expect, it} from "vitest";
import {AmTestSignal} from "./am-synthetic";

it("keeps am IQ continuous when a transfer splits mid-symbol or tone", () => {
  const signal = new AmTestSignal();
  const center = 120000000;
  const first = signal.process(center, 503);
  const second = signal.process(center, 1546);
  const expected = new AmTestSignal().process(center, 2049);
  expect([...first, ...second]).toEqual([...expected]);
  expect(new Set(expected).size).toBeGreaterThan(1);
});

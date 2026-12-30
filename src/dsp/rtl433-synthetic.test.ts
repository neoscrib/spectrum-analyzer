import {expect, it} from "vitest";
import {Rtl433TestSignal} from "./rtl433-synthetic";

it("keeps rtl433 IQ continuous when a transfer splits mid-symbol or tone", () => {
  const signal = new Rtl433TestSignal();
  const center = 433750000;
  const first = signal.process(center, 503);
  const second = signal.process(center, 1546);
  const expected = new Rtl433TestSignal().process(center, 2049);
  expect([...first, ...second]).toEqual([...expected]);
  expect(new Set(expected).size).toBeGreaterThan(1);
});

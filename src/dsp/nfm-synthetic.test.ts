import {expect, it} from "vitest";
import {NfmTestSignal} from "./nfm-synthetic";

it("keeps nfm IQ continuous when a transfer splits mid-symbol or tone", () => {
  const signal = new NfmTestSignal();
  const center = 462400000;
  const first = signal.process(center, 503);
  const second = signal.process(center, 1546);
  const expected = new NfmTestSignal().process(center, 2049);
  expect([...first, ...second]).toEqual([...expected]);
  expect(new Set(expected).size).toBeGreaterThan(1);
});

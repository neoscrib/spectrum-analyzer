import {expect, it} from "vitest";
import {DmrSignal} from "./fixtures";

it("keeps phase and symbol timing continuous across a non-symbol-aligned input split", () => {
  const signal = new DmrSignal(false);
  const first = signal.process(438450000, 503);
  const second = signal.process(438450000, 276);
  const whole = new DmrSignal(false).process(438450000, 779);
  expect(whole.slice(0, first.length)).toEqual(first);
  expect(whole.slice(first.length)).toEqual(second);
  expect(new Set(whole).size).toBeGreaterThan(10);
});

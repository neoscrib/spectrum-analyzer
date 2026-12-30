import {expect, it} from "vitest";
import {fft} from "./fft";

it("rejects invalid dimensions before changing either FFT buffer", () => {
  for (const [n, m] of [
    [0, 0],
    [3, 3],
    [8, 4]
  ] as const) {
    const re = new Float64Array(n).fill(1);
    const im = new Float64Array(m).fill(2);
    expect(() => fft(re, im)).toThrow(RangeError);
    expect(re.every((v) => v === 1)).toBe(true);
    expect(im.every((v) => v === 2)).toBe(true);
  }
});

it("preserves phase and bin order for a delayed unit impulse", () => {
  const re = Float64Array.of(0, 1, 0, 0);
  const im = new Float64Array(4);
  fft(re, im);
  for (const [k, value] of re.entries()) {
    expect(value).toBeCloseTo(Math.cos((k * Math.PI) / 2), 12);
    expect(im.at(k)).toBeCloseTo(-Math.sin((k * Math.PI) / 2), 12);
  }
});

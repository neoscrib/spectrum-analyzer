import {expect, it} from "vitest";
import {spectrum} from "./spectrum";

it("maps a positive complex tone above center and removes the DC component", () => {
  const iq = Uint8Array.from({length: 2048}, (_, n) =>
    Math.round(
      140 + 70 * Math.cos(((n >> 1) * Math.PI) / 4 - ((n % 2) * Math.PI) / 2)
    )
  );
  const bins = spectrum(iq, 1024);
  expect(bins.indexOf(Math.max(...bins))).toBe(640);
  expect(bins[512]).toBeLessThan(-90);
});

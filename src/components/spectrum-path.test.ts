import {expect, it} from "vitest";
import {spectrumPath} from "./spectrum-path";

it("keeps narrow peaks when several bins share a display pixel", () => {
  const points: number[][] = [];
  const point = (x: number, y: number) => {
    points.push([x, y]);
  };
  spectrumPath(
    {beginPath: () => {}, moveTo: point, lineTo: point},
    Float32Array.of(-70, -35, -10, -65),
    5,
    2,
    (p) => [2 * p, 2 * p + 2],
    (v) => -v
  );
  expect(points).toEqual([
    [5, 35],
    [6, 10]
  ]);
});

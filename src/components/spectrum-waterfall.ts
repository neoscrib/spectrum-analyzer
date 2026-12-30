import {binRange} from "../model";
import {spectrumPath} from "./spectrum-path";
import type {SpectrumLayout} from "./spectrum-layout";

export const palette = Array.from({length: 256}, (_, i) => {
  const t = i / 255;
  const stops: [number, number, number][] = [
    [9, 16, 27],
    [16, 40, 76],
    [26, 86, 126],
    [33, 158, 170],
    [139, 210, 142],
    [255, 213, 116]
  ];
  const at = t * (stops.length - 1);
  const a = Math.floor(at);
  const b = Math.min(stops.length - 1, a + 1);
  const f = at - a;
  const start = stops.at(a)!;
  const end = stops.at(b)!;
  const mix = (j: 0 | 1 | 2) =>
    Math.round(start.at(j)! + (end.at(j)! - start.at(j)!) * f);
  return [mix(0), mix(1), mix(2)] as const;
});

export interface Traces {
  average: Float32Array;
  peaks: Float32Array;
}

export const accumulate = (
  bins: Float32Array,
  traces: Traces | null
): Traces => {
  if (!traces || traces.average.length !== bins.length) {
    return {average: bins.slice(), peaks: bins.slice()};
  }
  const {average, peaks} = traces;
  /* oxlint-disable security/detect-object-injection -- All three buffers share the current FFT bin count. */
  for (let i = 0; i < bins.length; i++) {
    average[i] = 0.55 * average[i]! + 0.45 * bins[i]!;
    peaks[i] = Math.max(peaks[i]!, bins[i]!);
  }
  /* oxlint-enable security/detect-object-injection */

  return traces;
};

export const scrollWaterfall = (
  hctx: CanvasRenderingContext2D,
  bins: Float32Array,
  span: number,
  sampleRate: number,
  floor: number,
  dpr: number
): void => {
  const history = hctx.canvas;
  // Scroll once per actual FFT frame, rather than once per display refresh.
  const rowHeight = Math.max(1, Math.round(2 * dpr));
  hctx.drawImage(
    history,
    0,
    0,
    history.width,
    history.height - rowHeight,
    0,
    rowHeight,
    history.width,
    history.height - rowHeight
  );
  const row = hctx.createImageData(history.width, rowHeight);
  for (let x = 0; x < history.width; x++) {
    const [lo, hi] = binRange(x, history.width, bins.length, span, sampleRate);
    let value = -140;
    for (let b = lo; b < hi; b++) {
      value = Math.max(value, bins.at(b)!);
    }
    const color =
      palette[
        Math.round(Math.max(0, Math.min(1, (value - floor) / 75)) * 255)
      ]!;
    for (let y = 0; y < rowHeight; y++) {
      const at = (y * history.width + x) * 4;
      // oxlint-disable-next-line security/detect-object-injection -- RGBA byte offset in the waterfall row.
      row.data[at] = color[0];
      row.data[at + 1] = color[1];
      row.data[at + 2] = color[2];
      row.data[at + 3] = 255;
    }
  }
  hctx.putImageData(row, 0, 0);
};
export const drawTraces = (
  ctx: CanvasRenderingContext2D,
  layout: SpectrumLayout,
  traces: Traces,
  span: number,
  sampleRate: number,
  peakHold: boolean
): void => {
  const {left, right, top, w, dpr, yFor, chartBottom} = layout;
  const {peaks, average} = traces;
  const trace = (values: Float32Array, color: string, fill: boolean) => {
    spectrumPath(
      ctx,
      values,
      left,
      w,
      (px) => binRange(px, w, values.length, span, sampleRate),
      yFor
    );
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2 * dpr;
    ctx.stroke();
    if (fill) {
      ctx.lineTo(right, chartBottom);
      ctx.lineTo(left, chartBottom);
      ctx.closePath();
      const gradient = ctx.createLinearGradient(0, top, 0, chartBottom);
      gradient.addColorStop(0, "#7fdfb62a");
      gradient.addColorStop(1, "#7fdfb602");
      ctx.fillStyle = gradient;
      ctx.fill();
    }
  };
  if (peakHold && peaks) {
    trace(peaks, "#8e9a6570", false);
  }
  trace(average, "#8ae3bf", true);
};

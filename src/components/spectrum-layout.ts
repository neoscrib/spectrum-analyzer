import type {Settings} from "../model";

export interface SpectrumLayout {
  width: number;
  height: number;
  dpr: number;
  left: number;
  right: number;
  w: number;
  top: number;
  chartBottom: number;
  axisY: number;
  waterY: number;
  waterH: number;
  ceiling: number;
  xFor: (hz: number) => number;
  yFor: (db: number) => number;
}

export const spectrumLayout = (
  width: number,
  height: number,
  dpr: number,
  floor: number,
  s: Pick<Settings, "span" | "center">
): SpectrumLayout => {
  const left = Math.round(52 * dpr);
  const right = width - Math.round(16 * dpr);
  const w = right - left;
  const top = Math.round(30 * dpr);
  const chartBottom = Math.round(height * 0.49);
  const axisY = chartBottom + 25 * dpr;
  const waterY = chartBottom + 44 * dpr;
  const waterH = height - waterY - 12 * dpr;
  const ceiling = floor + 90;
  const yFor = (db: number) =>
    top + Math.max(0, Math.min(1, (ceiling - db) / 90)) * (chartBottom - top);
  const xFor = (hz: number) =>
    left + ((hz - s.center + s.span / 2) / s.span) * w;

  return {
    width,
    height,
    dpr,
    left,
    right,
    w,
    top,
    chartBottom,
    axisY,
    waterY,
    waterH,
    ceiling,
    xFor,
    yFor
  };
};

const drawFrequencies = (
  ctx: CanvasRenderingContext2D,
  layout: SpectrumLayout,
  s: Settings,
  cssWidth: number
): void => {
  const {dpr, w, left, top, chartBottom, axisY} = layout;
  const divisions = cssWidth < 650 ? 4 : 8;
  const precision = s.span < 200000 ? 4 : 3;
  const labelWidth = ctx.measureText(
    ((s.center + s.span / 2) / 1e6).toFixed(precision)
  ).width;
  // End labels face inward. Keep the grid and center label on phones
  // even if there isn't room for all of the intermediate frequencies.
  let labelStep = 1;
  while (
    labelStep < divisions / 2 &&
    (w * labelStep) / divisions < labelWidth * 1.5 + 8 * dpr
  ) {
    labelStep *= 2;
  }
  for (let i = 0; i <= divisions; i++) {
    const x = left + (w * i) / divisions;
    ctx.strokeStyle = "#1b252f";
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, chartBottom);
    ctx.stroke();
    if (i % labelStep) {
      continue;
    }
    ctx.fillStyle = "#8f9ca9";
    if (i === 0) {
      ctx.textAlign = "left";
    } else if (i === divisions) {
      ctx.textAlign = "right";
    } else {
      ctx.textAlign = "center";
    }
    ctx.fillText(
      ((s.center - s.span / 2 + (s.span * i) / divisions) / 1e6).toFixed(
        precision
      ),
      x,
      axisY
    );
  }
};

export const drawGrid = (
  ctx: CanvasRenderingContext2D,
  layout: SpectrumLayout,
  s: Settings,
  cssWidth: number
): void => {
  const {dpr, left, right, width, height, ceiling, yFor} = layout;
  ctx.fillStyle = "#0c1117";
  ctx.fillRect(0, 0, width, height);
  ctx.font = `${11 * dpr}px 'IBM Plex Mono',monospace`;
  ctx.lineWidth = dpr;
  for (let i = 0; i <= 6; i++) {
    const db = ceiling - i * 15;
    const y = yFor(db);
    ctx.strokeStyle = "#202b35";
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillStyle = "#7d8b99";
    ctx.textAlign = "right";
    ctx.fillText(String(db), left - 10 * dpr, y + 4 * dpr);
  }

  drawFrequencies(ctx, layout, s, cssWidth);
  ctx.textAlign = "left";
  ctx.fillStyle = "#667786";
  ctx.fillText("dBFS", left, 16 * dpr);
  ctx.textAlign = "right";
  ctx.fillText("MHz", right, 16 * dpr);
};

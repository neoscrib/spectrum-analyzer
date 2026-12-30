import type {Settings} from "../model";
import type {Candidate} from "../find-frequency/model";
import type {SpectrumLayout} from "./spectrum-layout";

export const drawChannel = (
  ctx: Pick<
    CanvasRenderingContext2D,
    | "beginPath"
    | "moveTo"
    | "lineTo"
    | "fillRect"
    | "stroke"
    | "fillStyle"
    | "strokeStyle"
    | "setLineDash"
  >,
  layout: SpectrumLayout,
  s: Settings
): void => {
  const {dpr, top, height, waterY, chartBottom, xFor} = layout;
  if (s.decoder !== "none") {
    const x1 = xFor(s.channel - s.bandwidth / 2);
    const x2 = xFor(s.channel + s.bandwidth / 2);
    const x = xFor(s.channel);
    ctx.fillStyle = "#eac17a0b";
    ctx.fillRect(x1, top, x2 - x1, chartBottom - top);
    ctx.strokeStyle = "#eac17a35";
    for (const edge of [x1, x2]) {
      ctx.beginPath();
      ctx.moveTo(edge, top);
      ctx.lineTo(edge, chartBottom);
      ctx.stroke();
    }
    ctx.strokeStyle = "#eac17a";
    ctx.setLineDash([4 * dpr, 4 * dpr]);
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, chartBottom);
    ctx.moveTo(x, waterY);
    ctx.lineTo(x, height);
    ctx.stroke();
    ctx.setLineDash([]);
  }
};

export const drawCandidates = (
  ctx: CanvasRenderingContext2D,
  layout: SpectrumLayout,
  candidates: Candidate[]
): void => {
  const {dpr, left, right, top, chartBottom, xFor} = layout;
  candidates.forEach((candidate, i) => {
    const x = xFor(candidate.frequency);
    if (x < left || x > right) {
      return;
    }
    ctx.fillStyle = candidate.confirmed ? "#91e5c022" : "#c1afff16";
    ctx.fillRect(
      xFor(candidate.low),
      top,
      Math.max(2 * dpr, xFor(candidate.high) - xFor(candidate.low)),
      chartBottom - top
    );
    ctx.strokeStyle = candidate.confirmed ? "#91e5c0" : "#c1afff";
    ctx.setLineDash([2 * dpr, 4 * dpr]);
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, chartBottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.font = `${10 * dpr}px 'IBM Plex Mono',monospace`;
    ctx.textAlign = "center";
    ctx.fillText(
      `FIND ${i + 1}`,
      Math.max(left + 22 * dpr, Math.min(right - 22 * dpr, x)),
      top + (14 + (i % 2) * 14) * dpr
    );
  });
};

export const drawCursor = (
  ctx: CanvasRenderingContext2D,
  layout: SpectrumLayout,
  s: Settings,
  position: number | null
): void => {
  const {left, right, w, chartBottom, dpr, top} = layout;
  if (position !== null) {
    const x = left + position * w;
    ctx.strokeStyle = "#d1dce45c";
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, chartBottom);
    ctx.stroke();
    const text = `${((s.center + (position - 0.5) * s.span) / 1e6).toFixed(4)} MHz`;
    ctx.font = `${12 * dpr}px 'IBM Plex Mono',monospace`;
    const tw = ctx.measureText(text).width + 16 * dpr;
    const tx = Math.max(left, Math.min(x + 10 * dpr, right - tw));
    ctx.fillStyle = "#26313e";
    ctx.fillRect(tx, top + 8 * dpr, tw, 24 * dpr);
    ctx.fillStyle = "#e4eaf0";
    ctx.textAlign = "left";
    ctx.fillText(text, tx + 8 * dpr, top + 24 * dpr);
  }
};
const drawEmpty = (
  ctx: CanvasRenderingContext2D,
  layout: SpectrumLayout,
  source: string
): void => {
  const {left, top, w, chartBottom, dpr} = layout;
  ctx.fillStyle = "#9ba9b6";
  ctx.textAlign = "center";
  ctx.font = `${14 * dpr}px 'DM Sans',sans-serif`;
  const emptyMessage = () => {
    if (source === "idle") {
      if (w < 300 * dpr) {
        return "Connect a receiver";
      }
      return "Connect a receiver to explore the spectrum";
    }
    return "Waiting for IQ samples…";
  };
  ctx.fillText(emptyMessage(), left + w / 2, top + (chartBottom - top) * 0.52);
  ctx.fillStyle = "#596a79";
  ctx.font = `${12 * dpr}px 'DM Sans',sans-serif`;
  ctx.fillText(
    "Or try a generated test signal",
    left + w / 2,
    top + (chartBottom - top) * 0.52 + 25 * dpr
  );
};
export const drawLabels = (
  ctx: CanvasRenderingContext2D,
  layout: SpectrumLayout,
  s: Settings,
  source: string,
  visible: boolean
): void => {
  const {dpr, top, left, right, xFor, waterY, waterH} = layout;
  if (!visible) {
    drawEmpty(ctx, layout, source);
  }
  if (s.decoder !== "none") {
    const x = xFor(s.channel);
    if (x >= left && x <= right) {
      ctx.fillStyle = "#eac17a";
      ctx.font = `${10 * dpr}px 'IBM Plex Mono',monospace`;
      ctx.textAlign = "center";
      ctx.fillText(
        s.decoder.toUpperCase(),
        Math.max(left + 20 * dpr, Math.min(right - 20 * dpr, x)),
        top - 9 * dpr
      );
    }
  }
  ctx.fillStyle = "#627383";
  ctx.font = `${10 * dpr}px 'IBM Plex Mono',monospace`;
  ctx.textAlign = "right";
  ctx.save();
  ctx.translate(17 * dpr, waterY + waterH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("WATERFALL · TIME", 50 * dpr, 0);
  ctx.restore();
};

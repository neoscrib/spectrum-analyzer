import type * as plotModule from "../gpu/plot";
import {useEffect, useRef, type RefObject} from "react";
import {fallback} from "../gpu/runtime";
import type {Candidate} from "../find-frequency/model";
import type {Settings} from "../model";
import {spectrumLayout, drawGrid} from "./spectrum-layout";
import {
  drawChannel,
  drawCandidates,
  drawCursor,
  drawLabels
} from "./spectrum-overlay";
import {
  accumulate,
  drawTraces,
  palette,
  scrollWaterfall,
  type Traces
} from "./spectrum-waterfall";

interface SpectrumControls {
  settings: Settings;
  floor: number;
  frozen: boolean;
  peakHold: boolean;
  source: string;
  sampleRate: number;
  candidates: Candidate[];
}
interface PlotRefs {
  canvas: RefObject<HTMLCanvasElement | null>;
  hover: RefObject<number | null>;
  reset: React.RefObject<number>;
}

export const useSpectrumPlot = (
  data: RefObject<Float32Array | null>,
  controls: SpectrumControls
): PlotRefs => {
  const {settings, source, sampleRate} = controls;
  const canvas = useRef<HTMLCanvasElement>(null);
  const hover = useRef<number | null>(null);

  const current = useRef(controls);
  useEffect(() => {
    current.current = controls;
  }, [controls]);
  const reset = useRef(0);
  useEffect(() => {
    reset.current++;
  }, [settings.center, settings.span, source, sampleRate]);
  useEffect(() => {
    const c = canvas.current!;
    const ctx = c.getContext("2d")!;
    const history = document.createElement("canvas");
    const hctx = history.getContext("2d")!;
    let previous: Float32Array | null = null;
    let visible: Float32Array | null = null;

    let traces: Traces | null = null;
    let lastReset = -1;
    let animation = 0;
    let plot: Awaited<ReturnType<typeof plotModule.openPlot>>;
    let opening = false;
    let generation = 0;
    let lastState: typeof current.current | undefined;
    let lastHover: number | null = null;
    let timing: number[] = [];
    const close = () => {
      generation++;
      plot?.dispose();
      plot = undefined;
    };
    const draw = () => {
      animation = requestAnimationFrame(draw);
      const {
        settings: s,
        floor,
        frozen,
        peakHold,
        source,
        sampleRate,
        candidates
      } = current.current;
      const rect = c.getBoundingClientRect();
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      if (!width || !height) {
        return;
      }
      if (
        c.width !== width ||
        c.height !== height ||
        lastReset !== reset.current
      ) {
        close();
        opening = false;
        timing = [];
        lastState = undefined;
        c.width = width;
        c.height = height;
        history.width = Math.max(
          1,
          width - Math.round(52 * dpr) - Math.round(16 * dpr)
        );
        history.height = Math.max(1, Math.round(height * 0.44));
        hctx.fillStyle = "#09101b";
        hctx.fillRect(0, 0, history.width, history.height);
        previous = visible = null;
        traces = null;
        lastReset = reset.current;
      }

      const layout = spectrumLayout(width, height, dpr, floor, s);
      const {w, left, top, chartBottom, waterY, waterH} = layout;
      const bins = data.current;
      const changed = bins && bins !== previous && !frozen;
      if (
        plot?.busy ||
        (!changed &&
          lastState === current.current &&
          lastHover === hover.current)
      ) {
        return;
      }
      lastHover = hover.current;
      lastState = current.current;
      if (changed) {
        if (!opening && s.acceleration !== "cpu" && timing.length >= 8) {
          opening = true;
          const token = generation;
          void import("../gpu/plot")
            .then(({openPlot}) =>
              openPlot(
                s.acceleration,
                {
                  width: w,
                  chart: chartBottom - top,
                  water: waterY - top,
                  height: waterH,
                  historyHeight: history.height,
                  dpr,
                  span: s.span,
                  rate: sampleRate,
                  count: bins.length
                },
                palette
              )
            )
            .then((result) => {
              if (!result) {
                return;
              }
              if (token !== generation || !traces) {
                return result.dispose();
              }
              try {
                result.seed(traces.average, traces.peaks, hctx);
                plot = result;
              } catch (e) {
                result.dispose();
                fallback("Spectrum and waterfall", e);
              }
            })
            .catch((e) => fallback("Spectrum and waterfall", e));
        }
        visible = bins;
        previous = bins;
      }
      let elapsed = 0;
      // Keep the CPU version current during the short GPU trial.
      if (bins && changed && (!plot || plot.testing)) {
        const start = performance.now();

        traces = accumulate(bins, traces);
        scrollWaterfall(hctx, bins, s.span, sampleRate, floor, dpr);
        elapsed = performance.now() - start;
      }
      drawGrid(ctx, layout, s, rect.width);
      let rendered = false;
      if (plot && visible) {
        try {
          if (
            !plot.draw(
              ctx,
              left,
              top,
              visible,
              !!changed,
              floor,
              peakHold,
              timing
            )
          ) {
            close();
          }
          rendered = true;
        } catch (e) {
          // Device memory is no longer available. Restart the history
          // instead of showing a stale waterfall from before the switch.
          if (!plot.testing) {
            hctx.fillStyle = "#09101b";
            hctx.fillRect(0, 0, history.width, history.height);
            traces = accumulate(visible, null);
          }
          close();
          previous = null;
          lastState = undefined;
          fallback("Spectrum and waterfall", e);
        }
      }
      if (!rendered) {
        ctx.drawImage(history, left, waterY, w, waterH);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, w, height - top);
      ctx.clip();

      drawChannel(ctx, layout, s);
      if (!rendered && visible && traces) {
        const start = performance.now();
        drawTraces(ctx, layout, traces, s.span, sampleRate, peakHold);
        if (changed && timing.length < 8) {
          timing.push(elapsed + (performance.now() - start));
        }
      }
      drawCandidates(ctx, layout, candidates);
      drawCursor(ctx, layout, s, hover.current);
      ctx.restore();
      drawLabels(ctx, layout, s, source, !!visible);
    };
    animation = requestAnimationFrame(draw);
    return () => {
      close();
      cancelAnimationFrame(animation);
    };
  }, [data, settings.acceleration]);

  return {canvas, hover, reset};
};

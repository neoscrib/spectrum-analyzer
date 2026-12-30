import {CollapsibleSection} from "./CollapsibleSection";
import {InlineSelect} from "./InlineSelect";
import {PlotRefresh} from "./PlotRefresh";
import {decayTimesMs, type MultiplexOptions} from "../plot-settings";
import {useEffect, useRef, useState, type RefObject} from "react";
import type {MultiplexSpectrum} from "../types";
import {MULTIPLEX_MAX_HZ} from "../dsp/multiplex-spectrum";
import {spectrumPath} from "./spectrum-path";
import {Trial} from "../gpu/trial";
import type {Acceleration} from "../gpu/runtime";

type MultiplexPlot = Awaited<
  ReturnType<typeof import("../gpu/plot").multiplexPlot>
>;

export function MultiplexSpectrumView({
  data,
  options,
  onOptionsChange,
  acceleration,
  active,
  test,
  expanded,
  onExpandedChange
}: {
  data: RefObject<MultiplexSpectrum | null>;
  options: MultiplexOptions;
  onOptionsChange: (options: MultiplexOptions) => void;
  acceleration: Acceleration;
  active: boolean;
  test: boolean;
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [range, setRange] = useState(80);
  const [ceiling, setCeiling] = useState(0);
  const current = useRef({range, ceiling, active});
  current.current = {range, ceiling, active};

  useEffect(() => {
    if (!expanded) {
      return;
    }
    const c = canvas.current!;
    const ctx = c.getContext("2d")!;
    let trial: Trial<MultiplexPlot> | undefined;
    let lastFrame: MultiplexSpectrum | null | undefined;
    let lastControls: typeof current.current | undefined;
    let lastDpr = 0;
    let animation = 0;
    const draw = () => {
      animation = requestAnimationFrame(draw);
      const rect = c.getBoundingClientRect();
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      if (width <= 68 * dpr || height <= 74 * dpr) {
        return;
      }
      const frame = data.current;
      const {range, ceiling, active} = current.current;
      const resized =
        c.width !== width || c.height !== height || dpr !== lastDpr;
      const fresh = frame !== lastFrame;
      if (
        !resized &&
        !fresh &&
        lastControls?.range === range &&
        lastControls.ceiling === ceiling &&
        lastControls.active === active
      ) {
        return;
      }
      if (
        resized ||
        frame?.sampleRate !== lastFrame?.sampleRate ||
        frame?.fftSize !== lastFrame?.fftSize
      ) {
        trial?.dispose();
        trial = undefined;
      }
      if (trial?.ready?.busy) {
        return;
      }
      lastFrame = frame;
      lastControls = current.current;
      lastDpr = dpr;
      if (resized) {
        c.width = width;
        c.height = height;
      }
      const left = Math.round(52 * dpr);
      const right = width - Math.round(16 * dpr);
      const w = right - left;
      const top = Math.round(38 * dpr);
      const bottom = height - Math.round(36 * dpr);
      const xFor = (hz: number) => left + (hz / MULTIPLEX_MAX_HZ) * w;
      const yFor = (db: number) =>
        top + Math.max(0, Math.min(1, (ceiling - db) / range)) * (bottom - top);
      ctx.fillStyle = "#0c1117";
      ctx.fillRect(0, 0, width, height);
      for (const [lo, hi, color] of [
        [0, 15000, "#8ae3bf0a"],
        [23000, 53000, "#8abfe30b"]
      ] as const) {
        ctx.fillStyle = color;
        ctx.fillRect(xFor(lo), top, xFor(hi) - xFor(lo), bottom - top);
      }
      ctx.lineWidth = dpr;
      ctx.font = `${10 * dpr}px 'IBM Plex Mono',monospace`;
      for (let i = 0; i <= 4; i++) {
        const db = ceiling - (i * range) / 4;
        const y = yFor(db);
        ctx.strokeStyle = "#202b35";
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
        ctx.stroke();
        ctx.fillStyle = "#8f9ca9";
        ctx.textAlign = "right";
        ctx.fillText(String(db), left - 9 * dpr, y + 4 * dpr);
      }
      for (const hz of [0, 10000, 20000, 30000, 40000, 50000, 60000, 65000]) {
        if (rect.width < 500 && hz === 60000) {
          continue;
        }
        const x = xFor(hz);
        ctx.strokeStyle = "#1b252f";
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        ctx.fillStyle = "#8f9ca9";
        if (hz === 0) {
          ctx.textAlign = "left";
        } else if (hz === 65000) {
          ctx.textAlign = "right";
        } else {
          ctx.textAlign = "center";
        }
        ctx.fillText(String(hz / 1000), x, bottom + 21 * dpr);
      }
      if (frame) {
        // Use the tap's actual rate and FFT length, never the 48 kHz PCM rate.
        const binsPerPixel =
          ((MULTIPLEX_MAX_HZ / frame.sampleRate) * frame.fftSize) / w;
        const count = frame.bins.length;
        const binsForPixel = (px: number): [number, number] => {
          const lo = Math.min(count - 1, Math.floor(px * binsPerPixel));
          return [
            lo,
            Math.min(
              count,
              Math.max(lo + 1, Math.ceil((px + 1) * binsPerPixel))
            )
          ];
        };
        trial ??= new Trial(acceleration, "WFM multiplex plot", async (hw) =>
          (await import("../gpu/plot")).multiplexPlot(
            hw,
            w,
            bottom - top,
            dpr,
            count,
            binsForPixel
          )
        );
        const gpu = trial.ready;
        const start = performance.now();
        let drawn = false;
        if (gpu) {
          try {
            gpu.draw(ctx, left, top, frame.bins, ceiling - range, range);
            drawn = true;
          } catch (error) {
            trial.fail(error);
          }
        }
        if (!drawn) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(left, top, w, bottom - top);
          ctx.clip();
          spectrumPath(ctx, frame.bins, left, w, binsForPixel, yFor);
          ctx.strokeStyle = "#8ae3bf";
          ctx.lineWidth = 1.2 * dpr;
          ctx.stroke();
          ctx.lineTo(right, bottom);
          ctx.lineTo(left, bottom);
          ctx.closePath();
          const gradient = ctx.createLinearGradient(0, top, 0, bottom);
          gradient.addColorStop(0, "#7fdfb62a");
          gradient.addColorStop(1, "#7fdfb602");
          ctx.fillStyle = gradient;
          ctx.fill();
          ctx.restore();
        }
        if (fresh) {
          trial.record(drawn ? "gpu" : "cpu", start);
        }
      }
      const separator = w < 240 * dpr ? " " : " · ";
      for (const [hz, label, color] of [
        [19000, "pilot", "#eac17a"],
        [38000, "L−R", "#8abfe3"],
        [57000, "RDS", "#d6a4e7"]
      ] as const) {
        const x = xFor(hz);
        ctx.strokeStyle = color;
        ctx.setLineDash([3 * dpr, 4 * dpr]);
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.textAlign = "center";
        ctx.fillText(hz / 1000 + separator + label, x, top - 9 * dpr);
      }
      ctx.fillStyle = "#879b94";
      ctx.textAlign = "left";
      ctx.fillText("dB", left, 13 * dpr);
      ctx.textAlign = "right";
      ctx.fillText(
        frame
          ? `${frame.sampleRate / 1000} kSPS · ${(frame.sampleRate / frame.fftSize).toFixed(1)} Hz/bin`
          : "Awaiting multiplex samples",
        right,
        13 * dpr
      );
      ctx.fillText("kHz", right, height - 3 * dpr);
      if (!frame) {
        ctx.textAlign = "center";
        ctx.font = `${13 * dpr}px 'DM Sans',sans-serif`;
        const emptyMessage = () => {
          if (active) {
            return "Averaging multiplex power…";
          }
          if (w < 300 * dpr) {
            return "Start WFM or try a test signal";
          }
          return "Start WFM reception or try the FM test signal";
        };
        ctx.fillText(emptyMessage(), left + w / 2, (top + bottom) / 2);
      }
    };
    animation = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(animation);
      trial?.dispose();
    };
  }, [data, expanded, acceleration]);

  return (
    <CollapsibleSection
      className="decoder-details multiplex-panel"
      aria-label="FM multiplex spectrum"
      title="Multiplex spectrum"
      mobileOnly={false}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      header={
        <div className="decoder-heading">
          <h2>Multiplex spectrum</h2>
          <span className="chip">0–65 kHz</span>
        </div>
      }
    >
      <div className="multiplex-toolbar">
        <label>
          Vertical zoom
          <InlineSelect
            aria-label="Multiplex dB range"
            value={range}
            onChange={(e) => setRange(Number(e.target.value))}
          >
            {[40, 60, 80, 100].map((value) => (
              <option key={value} value={value}>
                {value} dB range
              </option>
            ))}
          </InlineSelect>
        </label>
        <div className="multiplex-level">
          <label>
            Top
            <input
              aria-label="Multiplex top level"
              type="range"
              min="-60"
              max="0"
              step="5"
              value={ceiling}
              onChange={(e) => setCeiling(Number(e.target.value))}
            />
          </label>
          <output>
            {ceiling - range} to {ceiling} dB
          </output>
        </div>
        <div className="multiplex-timing">
          <PlotRefresh
            multiplex
            fps={options.fps}
            onChange={(fps) => onOptionsChange({...options, fps})}
          />
          <label>
            Decay
            <InlineSelect
              aria-label="Multiplex decay time"
              value={options.decayMs}
              onChange={(e) =>
                onOptionsChange({...options, decayMs: Number(e.target.value)})
              }
            >
              {decayTimesMs.map((ms) => (
                <option key={ms} value={ms}>
                  {ms / 1000} s
                </option>
              ))}
            </InlineSelect>
          </label>
        </div>
      </div>
      <canvas
        ref={canvas}
        className="multiplex-canvas"
        role="img"
        aria-label="One-sided FM multiplex spectrum, 0 to 65 kHz. References: 19 kHz pilot, 38 kHz stereo difference, 57 kHz RDS/RBDS."
      />
      <ul className="multiplex-legend">
        <li>
          <i className="multiplex-mono" />
          0–15 kHz · mono audio (L+R)
        </li>
        <li>
          <i className="multiplex-pilot" />
          19 kHz · stereo pilot
        </li>
        <li>
          <i className="multiplex-difference" />
          23–53 kHz · L−R, centered at 38 kHz
        </li>
        <li>
          <i className="multiplex-rds" />
          57 kHz · RDS/RBDS reference
        </li>
      </ul>
      <p className="caption">
        Hann window · {options.decayMs / 1000} s power averaging. Shorter decay
        follows changes faster. Levels are relative to a full-deviation (75 kHz)
        tone; zoom changes only this display. The 57 kHz marker is a frequency
        reference, not RDS detection.
      </p>
      {test && (
        <p className="p25-test-note">
          Generated FM test signal · 19 kHz pilot and encoded test RDS around 57
          kHz. Station information appears in the RDS/RBDS panel.
        </p>
      )}
    </CollapsibleSection>
  );
}

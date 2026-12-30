import type {RefObject} from "react";
import {Camera, Pause, Play, RotateCcw} from "lucide-react";
import type {Candidate} from "../find-frequency/model";
import {clampChannel, frequencyAt, SAMPLE_RATE, type Settings} from "../model";
import {useSpectrumPlot} from "./useSpectrumPlot";

interface ISpectrumProps {
  data: RefObject<Float32Array | null>;
  sampleRate?: number;
  settings: Settings;
  source: string;
  floor: number;
  frozen: boolean;
  peakHold: boolean;
  onChannel: (hz: number) => void;
  onFreeze: () => void;
  onReset: () => void;
  candidates?: Candidate[];
}

export const Spectrum: React.FC<ISpectrumProps> = ({
  data,
  sampleRate = SAMPLE_RATE,
  settings,
  source,
  floor,
  frozen,
  peakHold,
  onChannel,
  onFreeze,
  onReset,
  candidates = []
}) => {
  const {canvas, hover, reset} = useSpectrumPlot(data, {
    settings,
    source,
    floor,
    frozen,
    peakHold,
    sampleRate,
    candidates
  });
  const exportImage = () => {
    const a = document.createElement("a");
    a.download = `spectrum-${(settings.center / 1e6).toFixed(3)}MHz-${source}.png`;
    a.href = canvas.current!.toDataURL("image/png");
    a.click();
  };

  return (
    <>
      <div className="plot-toolbar">
        <div className="legend">
          <i /> Spectrum{" "}
          <span className="legend-channel">
            <i /> Decoder channel
          </span>
        </div>
        <div className="plot-actions">
          <button
            className={frozen ? "small active" : "small"}
            onClick={onFreeze}
            aria-pressed={frozen}
          >
            {frozen ? <Play size={14} /> : <Pause size={14} />}
            {frozen ? "Resume view" : "Freeze view"}
          </button>
          <button
            className="icon-button"
            aria-label="Reset peak hold and waterfall"
            title="Reset peak hold and waterfall"
            onClick={() => {
              reset.current++;
              onReset();
            }}
          >
            <RotateCcw size={15} />
          </button>
          <button
            className="icon-button"
            aria-label="Save spectrum PNG"
            title="Save spectrum PNG"
            onClick={exportImage}
          >
            <Camera size={16} />
          </button>
        </div>
      </div>
      <canvas
        ref={canvas}
        className="spectrum-canvas"
        role="slider"
        tabIndex={0}
        aria-label="Decoder frequency on spectrum"
        aria-valuemin={
          settings.center - sampleRate / 2 + settings.bandwidth / 2
        }
        aria-valuemax={
          settings.center + sampleRate / 2 - settings.bandwidth / 2
        }
        aria-valuenow={settings.channel}
        aria-valuetext={`${(settings.channel / 1e6).toFixed(4)} MHz`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          hover.current = Math.max(
            0,
            Math.min(1, (e.clientX - r.left - 52) / (r.width - 68))
          );
        }}
        onPointerLeave={() => {
          hover.current = null;
        }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onChannel(
            clampChannel(
              settings,
              frequencyAt(
                e.clientX - r.left - 52,
                r.width - 68,
                settings.center,
                settings.span
              )
            )
          );
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            onChannel(
              clampChannel(
                settings,
                settings.channel +
                  (e.key === "ArrowLeft" ? -1 : 1) *
                    (e.shiftKey ? 100000 : 10000)
              )
            );
          }
        }}
      />
    </>
  );
};

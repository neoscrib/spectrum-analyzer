import {ChevronDown, Minus, Plus} from "lucide-react";
import {moveCenter, SAMPLE_RATE} from "../model";
import {mhz, spanLabel} from "./frequency-format";

import {useAnalyzer} from "./useAnalyzer";

export const SpectrumTuning: React.FC = () => {
  const {
    tuning: {apply, zoom},
    hardware: {
      settings,
      centerInput,
      source,
      replayView,
      setCenterInput,
      busy,
      setSettings
    },
    display: {centerLimits, displaySettings, inputRate}
  } = useAnalyzer();

  return (
    <div className="tuning-bar">
      <form
        className="center-tuner"
        onSubmit={(e) => {
          e.preventDefault();
          void apply(moveCenter(settings, Number(centerInput) * 1e6));
        }}
      >
        <label htmlFor="center">CENTER FREQUENCY</label>
        <div className="frequency-input">
          <input
            id="center"
            type="number"
            min={centerLimits.minHz / 1e6}
            max={centerLimits.maxHz / 1e6}
            step="0.0001"
            value={
              source === "replay" && replayView
                ? mhz(replayView.settings.center)
                : centerInput
            }
            onChange={(e) => setCenterInput(e.target.value)}
            disabled={busy || source === "replay"}
          />
          <span>MHz</span>
          <button
            type="submit"
            className="tune-button"
            disabled={busy || source === "replay"}
          >
            Tune
          </button>
        </div>
      </form>
      <div className="span-control">
        <label htmlFor="span">DISPLAY SPAN</label>
        <div className="span-input">
          <button
            className="icon-button"
            aria-label="Zoom in"
            onClick={() => zoom(0.5)}
            disabled={displaySettings.span <= 25000}
          >
            <Minus size={15} />
          </button>
          <div className="select-wrap">
            <select
              id="span"
              value={displaySettings.span}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  span: Number(e.target.value)
                }))
              }
            >
              {[
                ...new Set([
                  20000000,
                  16000000,
                  12000000,
                  10000000,
                  8000000,
                  6000000,
                  4000000,
                  SAMPLE_RATE,
                  1200000,
                  600000,
                  300000,
                  150000,
                  75000,
                  25000,
                  displaySettings.span,
                  inputRate
                ])
              ]
                .filter((v) => v <= inputRate)
                .sort((a, b) => b - a)
                .map((v) => (
                  <option key={v} value={v}>
                    {spanLabel(v)}
                  </option>
                ))}
            </select>
            <ChevronDown size={13} />
          </div>
          <button
            className="icon-button"
            aria-label="Zoom out"
            onClick={() => zoom(2)}
            disabled={displaySettings.span >= inputRate}
          >
            <Plus size={15} />
          </button>
        </div>
      </div>
    </div>
  );
};

import {ChevronDown, Minus, Plus} from "lucide-react";
import {SAMPLE_RATE} from "../model";
import {spanLabel} from "./frequency-format";

import {useAnalyzer} from "./useAnalyzer";

export const SpectrumTuning: React.FC = () => {
  const {
    tuning: {zoom},
    hardware: {setSettings},
    display: {displaySettings, inputRate}
  } = useAnalyzer();

  return (
    <div className="tuning-bar">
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

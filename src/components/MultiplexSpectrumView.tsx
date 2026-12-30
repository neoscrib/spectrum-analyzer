import {ChartNoAxesCombined} from "lucide-react";
import {CollapsibleSection} from "./CollapsibleSection";
import {InlineSelect} from "./InlineSelect";
import {PlotRefresh} from "./PlotRefresh";
import {decayTimesMs, type MultiplexOptions} from "../plot-settings";
import type {RefObject} from "react";
import type {MultiplexSpectrum} from "../types";
import type {Acceleration} from "../gpu/runtime";
import {useMultiplexPlot} from "./useMultiplexPlot";

interface IMultiplexSpectrumViewProps {
  data: RefObject<MultiplexSpectrum | null>;
  options: MultiplexOptions;
  onOptionsChange: (options: MultiplexOptions) => void;
  acceleration: Acceleration;
  active: boolean;
  test: boolean;
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
}

export const MultiplexSpectrumView: React.FC<IMultiplexSpectrumViewProps> = ({
  data,
  options,
  onOptionsChange,
  acceleration,
  active,
  test,
  expanded,
  onExpandedChange
}) => {
  const {range, setRange, ceiling, setCeiling, canvas} = useMultiplexPlot({
    active,
    expanded,
    data,
    acceleration
  });

  return (
    <CollapsibleSection
      icon={ChartNoAxesCombined}
      className="decoder-details multiplex-panel"
      aria-label="FM multiplex spectrum"
      title="Multiplex spectrum"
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
};

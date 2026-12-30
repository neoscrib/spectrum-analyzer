import {InlineSelect} from "./InlineSelect";
import {multiplexRates, spectrumRates} from "../plot-settings";

interface IPlotRefreshProps {
  multiplex?: boolean;
  fps: number;
  onChange: (value: number) => void;
}

export const PlotRefresh: React.FC<IPlotRefreshProps> = ({
  multiplex = false,
  fps,
  onChange
}) => {
  return (
    <label className="plot-refresh">
      Refresh
      <InlineSelect
        aria-label={
          multiplex
            ? "Multiplex refresh rate"
            : "Spectrum and waterfall refresh rate"
        }
        title={
          multiplex
            ? "Target updates per second of signal, rounded to whole FFT windows."
            : "Target updates per second. Default waits at least 30 ms between frames. Actual rates depend on the receiver and browser."
        }
        value={fps}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {(multiplex ? multiplexRates : spectrumRates).map((rate) => (
          <option key={rate} value={rate}>
            {rate ? rate + " fps" : "Default"}
          </option>
        ))}
      </InlineSelect>
    </label>
  );
};

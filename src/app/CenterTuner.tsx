import {moveCenter} from "../model";
import {mhz} from "./frequency-format";
import {useAnalyzer} from "./useAnalyzer";

export const CenterTuner: React.FC = () => {
  const {
    tuning: {apply},
    hardware: {settings, centerInput, source, replayView, setCenterInput, busy},
    display: {centerLimits}
  } = useAnalyzer();

  return (
    <form
      className="center-tuner"
      onSubmit={(e) => {
        e.preventDefault();
        void apply(moveCenter(settings, Number(centerInput) * 1e6));
      }}
    >
      <label className="field-label" htmlFor="center">
        CENTER FREQUENCY
      </label>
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
  );
};

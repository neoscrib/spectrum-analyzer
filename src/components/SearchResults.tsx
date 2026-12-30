import type {Settings} from "../model";
import type {Candidate} from "../find-frequency/model";
import type {FrequencySearch, SearchState} from "../find-frequency/workflow";

import {mhz} from "./search-range";

interface ISearchResultsProps {
  state: SearchState;
  searching: boolean;
  ending: boolean;
  live: boolean;
  tuneCandidate: (c: Candidate) => Promise<void>;
  settings: Settings;
  runner: React.RefObject<FrequencySearch | null>;
}

export const SearchResults: React.FC<ISearchResultsProps> = ({
  state,
  searching,
  ending,
  live,
  tuneCandidate,
  settings,
  runner
}) => {
  return (
    <div
      className="find-table-wrap"
      role="region"
      aria-label="Frequency candidates"
      tabIndex={0}
    >
      <table className="find-table">
        <thead>
          <tr>
            <th>Candidate / estimated width</th>
            <th>Discovery evidence</th>
            <th>Confirmation evidence</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {state.candidates.map((c, i) => {
            const confirmationLabel = () => {
              if (c.confirmed) {
                return "Follows prompts";
              }
              if (c.triggerTrials) {
                return "Unconfirmed";
              }
              return "Not tested";
            };
            const stabilityLabel = () => {
              if (c.stableFrequency === true) {
                return "Same absolute frequency at both tuner positions.";
              }
              if (c.stableFrequency === false) {
                return "Peak shifted with the tuner; may be an artifact.";
              }
              return "Offset frequency check incomplete.";
            };
            return (
              <tr
                key={c.id}
                className={state.currentId === c.id ? "observing" : ""}
              >
                <td>
                  <strong>
                    {i + 1}. {mhz(c.frequency)} MHz
                  </strong>
                  <small>~{(c.bandwidth / 1000).toFixed(1)} kHz observed</small>
                </td>
                <td>
                  +{c.riseDb.toFixed(1)} dB peak vs. background
                  <small>
                    Changed in {c.activeVisits} of {c.visits} dwells
                  </small>
                </td>
                <td>
                  <span
                    className={`find-badge ${c.confirmed ? "confirmed" : ""}`}
                  >
                    {confirmationLabel()}
                  </span>
                  {c.triggerTrials > 0 && (
                    <>
                      <small>
                        Detected after {c.triggerHits} of {c.triggerTrials}{" "}
                        trigger prompts and during {c.idleHits} of{" "}
                        {c.idleTrials} idle intervals.
                      </small>
                      <small>{stabilityLabel()}</small>
                    </>
                  )}
                </td>
                <td>
                  <button
                    className="button small"
                    disabled={searching || ending || !live}
                    onClick={() => void tuneCandidate(c)}
                  >
                    Use frequency
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="caption">
        Up to 8 candidates · estimated frequencies and threshold widths depend
        on FFT resolution ({Math.round(settings.sampleRate / 2048)} Hz/bin),
        signal strength, and receiver calibration.{" "}
        {runner.current &&
          runner.current.evidence.binHz > settings.sampleRate / 2048 &&
          `This wide search groups measurements into ${Math.round(runner.current.evidence.binHz).toLocaleString()} Hz cells while retaining peak frequencies. `}
        Confirmation indicates correlation with your actions.
      </p>
    </div>
  );
};

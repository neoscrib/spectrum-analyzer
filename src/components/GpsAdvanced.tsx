import {Summary} from "./Summary";
import type {GpsOptions} from "../gps/model";

interface IGpsAdvancedProps {
  draft: GpsOptions;
  readOnly: boolean;
  setDraft: React.Dispatch<React.SetStateAction<GpsOptions>>;
  l2: boolean;
}

export const GpsAdvanced: React.FC<IGpsAdvancedProps> = ({
  draft,
  readOnly,
  setDraft,
  l2
}) => {
  return (
    <details className="gps-advanced">
      <Summary>Advanced acquisition</Summary>
      <div className="gps-controls">
        <label>
          Search frequency bias (Hz)
          <input
            type="number"
            aria-label="GPS search frequency bias"
            min={-200000}
            max={200000}
            value={draft.frequencyBiasHz}
            disabled={readOnly}
            onChange={(e) =>
              setDraft({...draft, frequencyBiasHz: Number(e.target.value)})
            }
          />
        </label>
        <label>
          Coherent integration
          <select
            aria-label="GPS coherent integration"
            value={draft.coherentMs}
            disabled={readOnly}
            onChange={(e) =>
              setDraft({
                ...draft,
                coherentMs: Number(e.target.value),
                dopplerStepHz: Math.min(
                  draft.dopplerStepHz,
                  500 / Number(e.target.value)
                )
              })
            }
          >
            {l2 ? (
              <option value={20}>20 ms · one complete CM symbol</option>
            ) : (
              <>
                <option value={1}>1 ms · tolerates bit transitions</option>
                <option value={2}>2 ms · narrower carrier bins</option>
              </>
            )}
          </select>
        </label>
        <label>
          Maximum tracking channels
          <select
            aria-label="GPS maximum channels"
            value={draft.maxChannels}
            disabled={readOnly}
            onChange={(e) =>
              setDraft({...draft, maxChannels: Number(e.target.value)})
            }
          >
            {[4, 8, 12, 16].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Maximum acquisition work per block
          <select
            aria-label="GPS processing budget"
            value={draft.workBudget}
            disabled={readOnly}
            onChange={(e) =>
              setDraft({...draft, workBudget: Number(e.target.value)})
            }
          >
            {[1, 2, 4, 8, 16].map((n) => (
              <option key={n} value={n}>
                {n} cells
              </option>
            ))}
          </select>
        </label>
        <label>
          Noise-model false-alarm target
          <select
            value={draft.pfa}
            aria-label="GPS false alarm target"
            disabled={readOnly}
            onChange={(e) => setDraft({...draft, pfa: Number(e.target.value)})}
          >
            {[0.000001, 0.0001, 0.001, 0.01].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="caption">
        Live GPS searches a snapshot in a separate worker when available. A busy
        worker takes fewer search steps. Tracking receives every IQ sample.
        Replay uses the selected fixed work limit. Carrier offset includes
        satellite Doppler and receiver oscillator error. Longer integrations
        improve sensitivity at greater CPU cost.{" "}
        {l2
          ? "A 40 ms window covers a full CM symbol at every code delay. Each extra integration adds 20 ms. Enter PRNs 1–63 to search GPS individually. Additional codes 159–210 support ranging-code tracking only."
          : "A 2 ms dwell can straddle a navigation-bit transition."}{" "}
        Applying settings restarts acquisition and tracking.
      </p>
    </details>
  );
};

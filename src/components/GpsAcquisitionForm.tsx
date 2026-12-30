import type {GpsOptions} from "../gps/model";

interface IGpsAcquisitionFormProps {
  prns: string;
  setPrns: React.Dispatch<React.SetStateAction<string>>;
  readOnly: boolean;
  draft: GpsOptions;
  setDraft: React.Dispatch<React.SetStateAction<GpsOptions>>;
  l2: boolean;
}

export const GpsAcquisitionForm: React.FC<IGpsAcquisitionFormProps> = ({
  prns,
  setPrns,
  readOnly,
  draft,
  setDraft,
  l2
}) => {
  return (
    <>
      <div className="gps-controls">
        <label>
          PRNs (all 1–32 or comma separated)
          <input
            aria-label="GPS PRNs"
            value={prns}
            onChange={(e) => setPrns(e.target.value)}
            disabled={readOnly}
            placeholder="all, or 1, 11, 12"
          />
        </label>
        <label>
          Doppler search ± Hz
          <input
            aria-label="GPS Doppler range"
            type="number"
            min={500}
            max={100000}
            step={500}
            value={draft.dopplerMaxHz}
            disabled={readOnly}
            onChange={(e) =>
              setDraft({...draft, dopplerMaxHz: Number(e.target.value)})
            }
          />
        </label>
        <label>
          Search step
          <select
            aria-label="GPS Doppler step"
            value={draft.dopplerStepHz}
            disabled={readOnly}
            onChange={(e) =>
              setDraft({...draft, dopplerStepHz: Number(e.target.value)})
            }
          >
            {(l2 ? [12.5, 25] : [125, 250, 500])
              .filter((n) => n <= 500 / draft.coherentMs)
              .map((n) => (
                <option value={n} key={n}>
                  {n} Hz
                </option>
              ))}
          </select>
        </label>
        <label>
          Sensitivity
          <select
            aria-label="GPS sensitivity"
            value={draft.noncoherent}
            disabled={readOnly}
            onChange={(e) =>
              setDraft({...draft, noncoherent: Number(e.target.value)})
            }
          >
            {(l2
              ? [
                  [1, "Fast"],
                  [2, "Balanced"],
                  [4, "Weak signals"]
                ]
              : [
                  [4, "Fast"],
                  [8, "Moderate"],
                  [16, "Balanced"],
                  [32, "Weak signals"],
                  [64, "Deep search"]
                ]
            ).map(([n, name]) => (
              <option value={n} key={n}>
                {name} · {n} {n === 1 ? "dwell" : "noncoherent dwells"}
              </option>
            ))}
          </select>
        </label>
      </div>
    </>
  );
};

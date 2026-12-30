import {useEffect, useState} from "react";
import {validateOok, type OokOptions} from "../ook/model";

interface IOokSettingsProps {
  options: OokOptions;
  onApply: (o: OokOptions) => Promise<boolean>;
  busy: boolean;
}

export const OokSettings: React.FC<IOokSettingsProps> = ({
  options,
  onApply,
  busy
}) => {
  const [draft, setDraft] = useState(options);
  const [error, setError] = useState("");
  useEffect(() => {
    setDraft(options);
    setError("");
  }, [options]);
  const set = <K extends keyof OokOptions>(key: K, value: OokOptions[K]) =>
    setDraft((d) => ({...d, [key]: value}));

  return (
    <form
      className="ook-config"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          validateOok(draft);
          setError("");
          void onApply(draft);
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
        }
      }}
    >
      <fieldset disabled={busy}>
        <div className="ook-options">
          <label>
            Threshold mode
            <select
              aria-label="OOK threshold mode"
              value={draft.threshold === null ? "auto" : "manual"}
              onChange={(e) =>
                set("threshold", e.target.value === "auto" ? null : -25)
              }
            >
              <option value="auto">Automatic · adaptive levels</option>
              <option value="manual">Manual · dBFS</option>
            </select>
          </label>
          {draft.threshold !== null && (
            <label>
              Threshold (dBFS)
              <input
                aria-label="OOK threshold dBFS"
                type="number"
                min="-90"
                max="-5"
                step="1"
                value={draft.threshold}
                onChange={(e) => set("threshold", e.target.valueAsNumber)}
              />
            </label>
          )}
          <label>
            Minimum pulse (µs)
            <input
              aria-label="OOK minimum pulse µs"
              type="number"
              min="25"
              max="5000"
              step="25"
              value={draft.minPulseUs}
              onChange={(e) => set("minPulseUs", e.target.valueAsNumber)}
            />
          </label>
          <label>
            Burst idle gap (µs)
            <input
              aria-label="OOK burst gap µs"
              type="number"
              min="1000"
              max="100000"
              step="100"
              value={draft.gapUs}
              onChange={(e) => set("gapUs", e.target.valueAsNumber)}
            />
          </label>
          <label>
            Interpretation
            <select
              aria-label="OOK bit interpretation"
              value={draft.encoding}
              onChange={(e) =>
                set("encoding", e.target.value as OokOptions["encoding"])
              }
            >
              <option value="raw">Raw pulse timings</option>
              <option value="pwm">PWM · short 0 / long 1 high</option>
              <option value="ppm">PPM · short 0 / long 1 low</option>
              <option value="nrz">NRZ · fixed bit clock</option>
            </select>
          </label>
          {draft.encoding !== "raw" && (
            <>
              <label>
                {draft.encoding === "nrz"
                  ? "Bit period (µs)"
                  : "Short duration (µs)"}
                <input
                  aria-label="OOK short duration µs"
                  type="number"
                  min="25"
                  max="10000"
                  value={draft.shortUs}
                  onChange={(e) => set("shortUs", e.target.valueAsNumber)}
                />
              </label>
              {draft.encoding !== "nrz" && (
                <label>
                  Long duration (µs)
                  <input
                    aria-label="OOK long duration µs"
                    type="number"
                    min="25"
                    max="10000"
                    value={draft.longUs}
                    onChange={(e) => set("longUs", e.target.valueAsNumber)}
                  />
                </label>
              )}
              <label className="checkbox-label ook-invert">
                <input
                  aria-label="Invert OOK bits"
                  type="checkbox"
                  checked={draft.invert}
                  onChange={(e) => set("invert", e.target.checked)}
                />
                Invert interpreted bits
              </label>
            </>
          )}
        </div>
        <button className="button" type="submit">
          Apply OOK settings
        </button>
        <span className="caption">
          {" "}
          Changes restart pulse acquisition; stored bursts stay available.
        </span>
      </fieldset>
      {error && (
        <p role="alert" className="error-banner">
          {error}
        </p>
      )}
    </form>
  );
};

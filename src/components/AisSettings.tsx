import {Summary} from "./Summary";
import {own} from "../own";
import {useEffect, useState} from "react";
import {validateAis, type AisBatch, type AisOptions} from "../ais/model";

interface IAisSettingsProps {
  o: AisOptions;
  b: AisBatch | null;
  setError: React.Dispatch<React.SetStateAction<string>>;
  busy: boolean;
  active: boolean;
  onApply: (options: AisOptions) => Promise<unknown>;
}

export const AisSettings: React.FC<IAisSettingsProps> = ({
  o,
  b,
  setError,
  busy,
  active,
  onApply
}) => {
  const [draft, setDraft] = useState(o);
  const [lat, setLat] = useState(o.receiver?.lat.toString() ?? "");
  const [lon, setLon] = useState(o.receiver?.lon.toString() ?? "");
  useEffect(() => {
    setDraft(o);
    setLat(o.receiver?.lat.toString() ?? "");
    setLon(o.receiver?.lon.toString() ?? "");
  }, [o]);
  const readOnly = busy || (active && b?.source === "replay");

  return (
    <details className="ais-details">
      <Summary>Receiver location and tracking settings</Summary>
      <div className="ais-controls">
        <label>
          AIS channels
          <select
            aria-label="AIS channels"
            value={draft.channels}
            disabled={readOnly}
            onChange={(e) =>
              setDraft({
                ...draft,
                channels: e.target.value as AisOptions["channels"]
              })
            }
          >
            <option value="both">AIS 1 + AIS 2</option>
            <option value="A">AIS 1 only · 161.975 MHz</option>
            <option value="B">AIS 2 only · 162.025 MHz</option>
          </select>
        </label>
        <label>
          Receiver latitude
          <input
            aria-label="AIS receiver latitude"
            type="number"
            step="any"
            min={-85}
            max={85}
            value={lat}
            disabled={readOnly}
            onChange={(e) => setLat(e.target.value)}
          />
        </label>
        <label>
          Receiver longitude
          <input
            aria-label="AIS receiver longitude"
            type="number"
            step="any"
            min={-180}
            max={180}
            value={lon}
            disabled={readOnly}
            onChange={(e) => setLon(e.target.value)}
          />
        </label>
        {(
          [
            ["rangeNm", "Outer range ring (NM)", 1, 200],
            ["expireSeconds", "Expire vessels after (s)", 60, 86400],
            ["positionSeconds", "Position freshness (s)", 10, 3600],
            ["staticSeconds", "Static-field freshness (s)", 60, 86400],
            ["historySeconds", "Trail retention (s)", 60, 86400]
          ] as const
        ).map(([key, label, min, max]) => (
          <label key={key}>
            {label}
            <input
              aria-label={`AIS ${label}`}
              type="number"
              min={min}
              max={max}
              value={own(draft, key)}
              disabled={readOnly}
              onChange={(e) =>
                setDraft({...draft, [key]: Number(e.target.value)})
              }
            />
          </label>
        ))}
      </div>
      <button
        className="button"
        disabled={readOnly}
        onClick={() =>
          void (async () => {
            setError("");
            try {
              if ((lat === "") !== (lon === "")) {
                throw Error("Enter both receiver coordinates, or clear both.");
              }
              const next = {
                ...draft,
                receiver:
                  lat === "" ? null : {lat: Number(lat), lon: Number(lon)}
              };
              validateAis(next);
              await onApply(next);
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            }
          })()
        }
      >
        {active ? "Apply & restart AIS" : "Save AIS settings"}
      </button>
      <p className="caption">
        Location is optional and entered manually. It affects distance, bearing
        and map rings; RF decoding never depends on it. Changing decoder
        settings restarts the AIS session.
      </p>
    </details>
  );
};

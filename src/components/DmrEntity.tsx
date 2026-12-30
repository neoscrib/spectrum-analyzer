import type {Observation} from "../dmr/model";
import {fmt} from "./dmr-format";

interface IDmrEntityProps {
  chosen: Observation;
  labels: Record<string, string>;
  saveLabels: (next: Record<string, string>) => void;
}

export const DmrEntity: React.FC<IDmrEntityProps> = ({
  chosen,
  labels,
  saveLabels
}) => {
  return (
    <div key={chosen.id} data-testid="dmr-entity">
      <div className="ais-detail-readings">
        <div>
          <span>
            Radio {chosen.id} · {chosen.protocol}
          </span>
          <strong>
            {chosen.lat.toFixed(6)}, {chosen.lon.toFixed(6)}
          </strong>
        </div>
        <div>
          <span>Altitude</span>
          <strong>{fmt(chosen.altitude, " m")}</strong>
        </div>
        <div>
          <span>Position UTC</span>
          <strong>{chosen.positionUTC ?? "Unavailable"}</strong>
        </div>
        <div>
          <span>Received</span>
          <strong>{chosen.receivedUTC ?? chosen.at.toFixed(3) + " s"}</strong>
        </div>
      </div>
      <form
        className="ais-toolbar ais-filter"
        onSubmit={(e) => {
          e.preventDefault();
          const next = {...labels};
          const field = new FormData(e.currentTarget).get("label");
          const label = typeof field === "string" ? field.trim() : "";
          if (label) {
            next[chosen.id] = label;
          } else {
            delete next[chosen.id];
          }
          if (Object.keys(next).length > 1024) {
            delete next[Object.keys(next).find((id) => id !== chosen.id)!];
          }
          saveLabels(next);
        }}
      >
        <label>
          Fleet label
          <input
            key={chosen.id + ":" + labels[chosen.id]}
            name="label"
            maxLength={64}
            defaultValue={labels[chosen.id] ?? ""}
            placeholder="Local label for this radio"
          />
        </label>
        <button className="button">Save label</button>
      </form>
    </div>
  );
};

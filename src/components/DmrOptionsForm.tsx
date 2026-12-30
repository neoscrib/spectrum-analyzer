import {Summary} from "./Summary";
import {useState} from "react";
import {validateDmr} from "../dmr/model";
import type {IDmrPanelProps} from "./DmrPanel";

interface IDmrOptionsFormProps extends Pick<
  IDmrPanelProps,
  "settings" | "onApply" | "busy" | "active" | "replay"
> {}

export const DmrOptionsForm: React.FC<IDmrOptionsFormProps> = ({
  settings: {dmr: o},
  onApply,
  busy,
  active,
  replay
}) => {
  const [error, setError] = useState("");

  return (
    <details className="ais-details">
      <Summary>
        Decoder settings ·{" "}
        {o.classify ? "automatic recognition" : "classification off"} ·{" "}
        {o.retention} s retention
      </Summary>
      <form
        onSubmit={(e) =>
          void (async () => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const get = (key: string) => Number(data.get(key));
            const receiver =
              data.get("lat") === "" && data.get("lon") === ""
                ? null
                : {
                    lat: data.get("lat") === "" ? NaN : get("lat"),
                    lon: data.get("lon") === "" ? NaN : get("lon")
                  };
            const next = {
              ...o,
              receiver,
              network: get("network"),
              groupNetwork: get("groupNetwork"),
              limit: get("limit"),
              stale: get("stale"),
              retention: get("retention"),
              classify: data.has("classify")
            };
            try {
              validateDmr(next);
              setError("");
              await onApply(next);
            } catch (e) {
              setError(String(e));
            }
          })()
        }
      >
        <div className="ais-controls">
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="classify"
              defaultChecked={o.classify}
            />
            Identify applications
          </label>
          <label>
            Mark stale after (s)
            <input
              required
              type="number"
              min="1"
              max="3600"
              name="stale"
              defaultValue={o.stale}
            />
          </label>
          <label>
            Retain for (s)
            <input
              required
              type="number"
              min="1"
              max="86400"
              name="retention"
              defaultValue={o.retention}
            />
          </label>
          <label>
            Records per history
            <input
              required
              type="number"
              min="16"
              max="1024"
              name="limit"
              defaultValue={o.limit}
            />
          </label>
          <label>
            Receiver latitude
            <input
              type="number"
              min="-85"
              max="85"
              step="any"
              name="lat"
              defaultValue={o.receiver?.lat}
            />
          </label>
          <label>
            Receiver longitude
            <input
              type="number"
              min="-180"
              max="180"
              step="any"
              name="lon"
              defaultValue={o.receiver?.lon}
            />
          </label>
          <label>
            Radio network octet
            <input
              type="number"
              min="1"
              max="222"
              name="network"
              placeholder="Unknown"
              defaultValue={o.network || ""}
            />
          </label>
          <label>
            Group network octet
            <input
              type="number"
              min="224"
              max="239"
              name="groupNetwork"
              placeholder="Unknown"
              defaultValue={o.groupNetwork || ""}
            />
          </label>
        </div>
        <p className="caption">
          Only enter known network prefixes for compressed UDP/IP. Leave both
          coordinates blank to hide the receiver. Applying settings clears this
          session.
        </p>
        <div className="ais-toolbar">
          <button className="button" disabled={busy || (active && !!replay)}>
            Apply DMR settings
          </button>
          {error && <span role="alert">{error}</span>}
        </div>
      </form>
    </details>
  );
};

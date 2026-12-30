import {Summary} from "./Summary";
import {InlineSelect} from "./InlineSelect";
import {useState} from "react";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";

interface IAdsbSettingsProps {
  setError: React.Dispatch<React.SetStateAction<string>>;
  settings: Settings;
  onSettings: (s: Settings) => void;
  busy: boolean;
  active: boolean;
  replay: ReplayState | null;
}

export const AdsbSettings: React.FC<IAdsbSettingsProps> = ({
  setError,
  settings,
  onSettings,
  busy,
  active,
  replay
}) => {
  const [lat, setLat] = useState(settings.adsb.receiver?.lat.toString() ?? "");
  const [lon, setLon] = useState(settings.adsb.receiver?.lon.toString() ?? "");

  return (
    <details>
      <Summary>Receiver location & decoder options</Summary>
      <p className="caption">
        Coordinates are optional. They enable distance/bearing, range checks and
        nearby surface CPR. Receiver-relative single-frame CPR assumes the
        aircraft is within the configured ambiguity range. Global airborne CPR
        works without coordinates.
      </p>
      <form
        className="adsb-form"
        onSubmit={(e) => {
          e.preventDefault();
          try {
            const receiver =
              lat.trim() === "" && lon.trim() === ""
                ? null
                : {lat: Number(lat), lon: Number(lon)};
            if ((lat.trim() === "") !== (lon.trim() === "")) {
              throw Error("Enter both coordinates.");
            }
            onSettings({
              ...settings,
              adsb: {...settings.adsb, receiver}
            });
            setError("");
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          }
        }}
      >
        <label>
          Receiver latitude
          <input
            aria-label="ADS-B receiver latitude"
            type="number"
            step="any"
            min={-85}
            max={85}
            value={lat}
            onChange={(e) => setLat(e.target.value)}
          />
        </label>
        <label>
          Receiver longitude
          <input
            aria-label="ADS-B receiver longitude"
            type="number"
            step="any"
            min={-180}
            max={180}
            value={lon}
            onChange={(e) => setLon(e.target.value)}
          />
        </label>
        <button
          disabled={busy || (active && !!replay)}
          className="button secondary"
        >
          Save receiver location
        </button>
      </form>
      <div className="adsb-map-controls">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={settings.adsb.correction}
            disabled={busy || (active && !!replay)}
            onChange={(e) =>
              onSettings({
                ...settings,
                adsb: {...settings.adsb, correction: e.target.checked}
              })
            }
          />{" "}
          Conservative one-bit correction · known addresses only
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={settings.adsb.localCpr}
            disabled={busy || (active && !!replay)}
            onChange={(e) =>
              onSettings({
                ...settings,
                adsb: {...settings.adsb, localCpr: e.target.checked}
              })
            }
          />{" "}
          Receiver-relative local CPR
        </label>
        <label>
          Maximum receiver range
          <InlineSelect
            aria-label="ADS-B maximum receiver range"
            value={settings.adsb.rangeNm}
            disabled={busy || (active && !!replay)}
            onChange={(e) =>
              onSettings({
                ...settings,
                adsb: {...settings.adsb, rangeNm: Number(e.target.value)}
              })
            }
          >
            {[25, 50, 100, 150, 180, 250, 300].map((n) => (
              <option value={n} key={n}>
                {n} NM
              </option>
            ))}
          </InlineSelect>
        </label>
      </div>
    </details>
  );
};

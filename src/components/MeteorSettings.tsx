import {Summary} from "./Summary";
import {own} from "../own";
import {useState} from "react";
import type {MeteorOptions} from "../meteor/model";
import {SATELLITES} from "../meteor/settings";
import {parseTle, predictPasses} from "../meteor/tracking";
import {MeteorPassList, type MeteorPassPrediction} from "./MeteorPassList";

interface IMeteorSettingsProps {
  setError: React.Dispatch<React.SetStateAction<string>>;
  draft: MeteorOptions;
  patch: (p: Partial<MeteorOptions>) => void;
  setPrediction: React.Dispatch<
    React.SetStateAction<MeteorPassPrediction | null>
  >;
  busy: boolean;
  replaying: boolean;
  applyOptions: (frequency?: number) => Promise<void>;
  prediction: MeteorPassPrediction | null;
}

export const MeteorSettings: React.FC<IMeteorSettingsProps> = ({
  setError,
  draft,
  patch,
  setPrediction,
  busy,
  replaying,
  applyOptions,
  prediction
}) => {
  const [fetching, setFetching] = useState(false);
  const refreshTle = async () => {
    setFetching(true);
    setError("");
    try {
      const response = await fetch(`/api/tle?id=${draft.satellite}`);
      const text = await response.text();
      if (!response.ok) {
        throw Error(
          response.headers.get("content-type")?.startsWith("text/plain") &&
            text.trim()
            ? text.trim().slice(0, 500)
            : `TLE refresh failed (HTTP ${response.status}). Your existing elements are unchanged. Try again later or paste orbital elements below.`
        );
      }
      parseTle(text, draft.satellite);
      patch({tle: text});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setFetching(false);
    }
  };
  const predict = () => {
    try {
      const sat = parseTle(draft.tle, draft.satellite);
      setPrediction({
        passes: predictPasses(sat, draft, Date.now(), draft.minElevation),
        satellite: SATELLITES.find((s) => s.id === draft.satellite)!.name,
        orbit: sat,
        observer: {
          latitude: draft.latitude,
          longitude: draft.longitude,
          altitude: draft.altitude
        }
      });
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const numberField = (
    label: string,
    key:
      | "frequencyBiasHz"
      | "latitude"
      | "longitude"
      | "altitude"
      | "minElevation"
      | "reacquireSeconds"
  ) => (
    <label>
      {label}
      <input
        type="number"
        value={own(draft, key) ?? 0}
        onChange={(e) => patch({[key]: Number(e.target.value)})}
      />
    </label>
  );

  return (
    <details className="meteor-config">
      <Summary>Transmission and Doppler settings</Summary>
      <fieldset disabled={busy || replaying} className="meteor-form">
        <label>
          Satellite profile
          <select
            value={draft.satellite}
            onChange={(e) => {
              const satellite = Number(e.target.value);
              patch({
                satellite,
                mode: satellite === 40069 ? "qpsk" : "oqpsk",
                nrzm: satellite !== 40069,
                tle: ""
              });
            }}
          >
            {SATELLITES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Modulation
          <select
            value={draft.mode}
            onChange={(e) =>
              patch({mode: e.target.value as MeteorOptions["mode"]})
            }
          >
            <option value="oqpsk">OQPSK</option>
            <option value="qpsk">QPSK</option>
          </select>
        </label>
        <label>
          Symbol rate
          <select
            value={draft.symbolRate}
            onChange={(e) => patch({symbolRate: Number(e.target.value)})}
          >
            <option value="72000">72 ksym/s</option>
            <option value="80000">80 ksym/s · experimental interleaving</option>
          </select>
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={draft.nrzm}
            onChange={(e) => patch({nrzm: e.target.checked})}
          />
          NRZ-M differential transport
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={draft.interleaved}
            onChange={(e) => patch({interleaved: e.target.checked})}
          />
          Interleaved · experimental, unvalidated
        </label>
        {numberField("Live frequency bias (Hz)", "frequencyBiasHz")}
        <label>
          Live residual carrier range (Hz)
          <input
            type="number"
            placeholder="Default"
            value={draft.carrierLimitHz ?? ""}
            onChange={(e) =>
              patch({
                carrierLimitHz:
                  e.target.value === "" ? undefined : Number(e.target.value)
              })
            }
          />
        </label>
        {numberField(
          "Live reacquire after no frames (s; 0 = off)",
          "reacquireSeconds"
        )}
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={draft.doppler}
            onChange={(e) =>
              patch({
                doppler: e.target.checked,
                dopplerPreference: e.target.checked ? "on" : "off"
              })
            }
          />
          Live orbital Doppler correction
        </label>
        {numberField("Observer latitude (°)", "latitude")}
        {numberField("Observer longitude (°)", "longitude")}
        {numberField("Observer altitude (m)", "altitude")}
        {numberField("Minimum pass elevation (°)", "minElevation")}
        <label className="meteor-wide">
          Orbital elements (TLE)
          <textarea
            aria-label="Meteor orbital elements"
            rows={3}
            value={draft.tle}
            onChange={(e) => patch({tle: e.target.value})}
          />
        </label>
        <div className="meteor-actions meteor-wide">
          <button
            className="button"
            disabled={fetching}
            onClick={() => void refreshTle()}
          >
            {fetching ? "Refreshing…" : "Refresh TLE"}
          </button>
          <button className="button" onClick={predict}>
            Predict passes
          </button>
          <button className="button" onClick={() => void applyOptions()}>
            Apply Meteor settings
          </button>
        </div>
        <p className="caption meteor-wide">
          Orbital elements from <a href="https://celestrak.org/">CelesTrak</a>,
          with <a href="https://db.satnogs.org/">SatNOGS DB</a> fallback.
          SatNOGS data: Libre Space Foundation,{" "}
          <a href="https://creativecommons.org/licenses/by-sa/4.0/">
            CC BY-SA 4.0
          </a>
          .
        </p>
        <div className="meteor-actions meteor-wide">
          Tune downlink:{" "}
          {[137100000, 137900000].map((hz) => (
            <button
              className="small"
              key={hz}
              onClick={() => void applyOptions(hz)}
            >
              {(hz / 1e6).toFixed(3)} MHz
            </button>
          ))}
        </div>
      </fieldset>
      <p className="caption">
        Verify the downlink and mode for your pass. Carrier tracking alone does
        not confirm LRPT; frame lock requires an attached sync marker and valid
        Reed–Solomon result. A matching TLE no more than 14 days old enables
        live Doppler by default when settings are applied. An explicit off
        choice is remembered. Verify your observer location before reception.
      </p>
      {prediction && prediction.passes.length > 0 && (
        <MeteorPassList prediction={prediction} />
      )}
    </details>
  );
};

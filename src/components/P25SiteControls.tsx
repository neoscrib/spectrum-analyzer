import {Summary} from "./Summary";
import {required} from "../required.ts";
import {useState} from "react";
import {ChevronDown} from "lucide-react";
import {
  controlMHz as mhz,
  MAX_CONTROLS,
  minnesotaArmer,
  siteFor,
  validControl
} from "../p25/profiles";
import type {P25Config} from "../p25/model";

interface IP25SiteControlsProps {
  sites: P25Config[];
  config: P25Config;
  control: number;
  onTune: (hz: number, site?: P25Config) => Promise<boolean>;
  onSave: (site: P25Config) => void;
}

export const P25SiteControls: React.FC<IP25SiteControlsProps> = ({
  sites,
  config,
  control,
  onTune,
  onSave
}) => {
  const [alternate, setAlternate] = useState("");
  const primary = required(config.controls[0], "P25 control channel");
  const saved = siteFor(sites, primary);
  const taken = minnesotaArmer.controls.some((hz) => siteFor(sites, hz));
  const hz = Math.round(Number(alternate) * 1e6);
  const owner = siteFor(sites, hz);

  return (
    <div className="p25-sites">
      <label className="field-label" htmlFor="p25-site">
        Control profile
      </label>
      <div className="select-wrap full">
        <select
          id="p25-site"
          value={saved ? primary : ""}
          onChange={(e) => {
            const value = e.target.value;
            if (value === "minnesota") {
              void onTune(required(minnesotaArmer.controls[0]), minnesotaArmer);
            } else if (value) {
              void onTune(Number(value));
            }
          }}
        >
          {!saved && <option value="">New site · {mhz(control)} MHz</option>}
          {sites.map((site) => (
            <option key={site.controls[0]} value={site.controls[0]}>
              {site.siteName || site.systemName || "Saved site"} ·{" "}
              {mhz(required(site.controls[0], "P25 control channel"))} MHz
            </option>
          ))}
          {!taken && (
            <optgroup label="Presets">
              <option value="minnesota">Minnesota ARMER · Ogilvie</option>
            </optgroup>
          )}
        </select>
        <ChevronDown size={13} />
      </div>
      <p className="caption">
        Set a control frequency above to switch sites. Aliases and listen
        settings save automatically for each site.
      </p>
      {!saved && (
        <button
          type="button"
          className="button rf-apply"
          onClick={() => onSave(config)}
        >
          Save current control frequency
        </button>
      )}
      {config.controls.length > 1 && (
        <div className="wwv-presets">
          {config.controls.map((f) => (
            <button
              type="button"
              key={f}
              disabled={f === control}
              onClick={() => void onTune(f)}
            >
              {mhz(f)} MHz
            </button>
          ))}
        </div>
      )}
      <details>
        <Summary>Alternate controls</Summary>
        <p className="caption">
          Add only controls for the same site. They share aliases, history and
          automatic control search.
        </p>
        {config.controls.slice(1).map((f) => (
          <div key={f} className="p25-alternate">
            {mhz(f)} MHz
            <button
              type="button"
              disabled={f === control}
              aria-label={`Remove alternate ${mhz(f)} MHz`}
              onClick={() =>
                onSave({
                  ...config,
                  controls: config.controls.filter((h) => h !== f)
                })
              }
            >
              Remove
            </button>
          </div>
        ))}
        {config.controls.length < MAX_CONTROLS && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!validControl(hz) || owner || hz === primary) {
                return;
              }
              onSave({...config, controls: [...config.controls, hz]});
              setAlternate("");
            }}
          >
            <div className="channel-input">
              <input
                aria-label="Alternate control frequency"
                type="number"
                min="24"
                max="1766"
                step="0.000001"
                placeholder="Frequency"
                required
                value={alternate}
                onChange={(e) => setAlternate(e.target.value)}
              />
              <span>MHz</span>
              <button type="submit" disabled={!!owner || hz === primary}>
                Add
              </button>
            </div>
            {(owner || hz === primary) && (
              <p className="caption">
                {owner && owner.controls[0] !== primary
                  ? "Already saved to another site."
                  : "Already on this site."}
              </p>
            )}
          </form>
        )}
      </details>
    </div>
  );
};

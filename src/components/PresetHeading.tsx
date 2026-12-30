import {downloadText} from "../download";
import {required} from "../required.ts";
import {Download, Upload, Radio} from "lucide-react";
import {validateLibrary, type PresetLibrary} from "../presets/model";

interface IPresetHeadingProps {
  library: PresetLibrary;
  scan: boolean;
  stop: () => Promise<void>;
  setLibrary: React.Dispatch<React.SetStateAction<PresetLibrary>>;
  setBankId: React.Dispatch<React.SetStateAction<string>>;
  setNotice: React.Dispatch<React.SetStateAction<string>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
}

export const PresetHeading: React.FC<IPresetHeadingProps> = ({
  library,
  scan,
  stop,
  setLibrary,
  setBankId,
  setNotice,
  setError
}) => {
  return (
    <div className="preset-heading">
      <div>
        <div className="eyebrow">FREQUENCY BANKS</div>
        <h2>
          <Radio size={19} /> Tune, monitor, explore.
        </h2>
        <p>Saved channels with their own decoder, filter, and squelch.</p>
      </div>
      <div className="preset-actions">
        <button
          onClick={() =>
            downloadText(
              "spectrum-presets.json",
              JSON.stringify(library, null, 2),
              "application/json"
            )
          }
        >
          <Download size={14} /> Export banks
        </button>
        <label className="preset-file">
          <Upload size={14} /> Import banks
          <input
            aria-label="Import preset banks"
            type="file"
            accept=".json,application/json"
            onChange={(e) =>
              void (async () => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) {
                  return;
                }
                try {
                  if (file.size > 1024 * 1024) {
                    throw Error("Use a preset library smaller than 1 MB.");
                  }
                  const value: unknown = JSON.parse(await file.text());
                  validateLibrary(value);
                  if (scan) {
                    await stop();
                  }
                  setLibrary(value);
                  setBankId(required(value.banks[0], "imported bank").id);
                  setNotice("Imported preset library.");
                  setError("");
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e));
                }
              })()
            }
          />
        </label>
      </div>
    </div>
  );
};

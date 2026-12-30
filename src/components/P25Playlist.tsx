import {required} from "../required.ts";
import {useState} from "react";
import {Download, Upload} from "lucide-react";
import {importSite} from "../p25/profiles";
import type {SeenTalkgroup, P25Config} from "../p25/model";
import {exportSdrtrunk, parseSdrtrunk, type ImportedPlaylist} from "../p25/xml";

interface IP25PlaylistProps {
  config: P25Config;
  control: number;
  seen: SeenTalkgroup[];
  setNotice: React.Dispatch<React.SetStateAction<string>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  sites: P25Config[];
  onTune: (hz: number, site?: P25Config) => Promise<boolean>;
  onChange: React.Dispatch<React.SetStateAction<P25Config>>;
}

export const P25Playlist: React.FC<IP25PlaylistProps> = ({
  config,
  control,
  seen,
  setNotice,
  setError,
  sites,
  onTune,
  onChange
}) => {
  const [imported, setImported] = useState<ImportedPlaylist | null>(null);
  const [siteIndex, setSiteIndex] = useState(0);
  const exportXml = () => {
    try {
      const blob = new Blob(
        [
          exportSdrtrunk(
            config,
            control,
            seen.map((s) => s.id)
          )
        ],
        {type: "application/xml"}
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "spectrum-p25.xml";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(
        "Exported SDRTrunk playlist with talkgroup and radio aliases, listen settings, and control frequencies."
      );
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const applyPlaylist = async () => {
    if (!imported) {
      return;
    }
    try {
      const site = importSite(sites, imported, siteIndex);
      if (
        !(await onTune(
          required(
            imported.sites.at(siteIndex)?.frequencies[0],
            "playlist frequency"
          ),
          site
        ))
      ) {
        return;
      }
      setImported(null);
      setNotice(
        `Imported ${site.siteName}. Unlisted talkgroups keep your default listen setting.`
      );
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <div className="p25-tools">
        <label>
          Site name
          <input
            aria-label="P25 Trunking site name"
            placeholder="Name this site"
            maxLength={160}
            value={config.siteName}
            onChange={(e) =>
              onChange((c) => ({...c, siteName: e.target.value}))
            }
          />
        </label>
        <button onClick={exportXml}>
          <Download size={14} /> Export SDRTrunk XML
        </button>
        <label className="p25-file">
          <Upload size={14} /> Import SDRTrunk XML
          <input
            type="file"
            accept=".xml,application/xml,text/xml"
            aria-label="Import SDRTrunk XML"
            onChange={(e) =>
              void (async () => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) {
                  return;
                }
                try {
                  if (file.size > 10 * 1024 * 1024) {
                    throw Error("Use a playlist smaller than 10 MB.");
                  }
                  const parsed = parseSdrtrunk(await file.text());
                  if (!parsed.sites.some((s) => s.supported)) {
                    throw Error(
                      "No supported P25 Phase I C4FM tuner channels found."
                    );
                  }
                  setImported(parsed);
                  setSiteIndex(parsed.sites.findIndex((s) => s.supported));
                  setError("");
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e));
                }
              })()
            }
          />
        </label>
      </div>
      {imported && (
        <div className="p25-import">
          <label>
            Playlist site
            <select
              aria-label="Playlist site"
              value={siteIndex}
              onChange={(e) => setSiteIndex(Number(e.target.value))}
            >
              {imported.sites.map((s, i) => (
                <option key={i} value={i} disabled={!s.supported}>
                  {s.name}
                  {!s.supported ? " · unsupported" : ""}
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => void applyPlaylist()}>
            Use imported site & aliases
          </button>
          <button onClick={() => setImported(null)}>Cancel</button>
        </div>
      )}
    </>
  );
};

import {channelMHz, suggestionKey} from "./dmr-format";
import type {Suggestion, Carrier} from "../dmr/discovery";
import type {Scan} from "./DmrDiscovery";

interface IDmrSurveyResultsProps {
  scan: Scan;
  carriers: Carrier[];
  suggestions: Suggestion[];
  running: boolean;
  selected: string[];
  setSelected: React.Dispatch<React.SetStateAction<string[]>>;
}

export const DmrSurveyResults: React.FC<IDmrSurveyResultsProps> = ({
  scan,
  carriers,
  suggestions,
  running,
  selected,
  setSelected
}) => {
  return (
    <div className="dmr-map-list" aria-label="Channel discovery results">
      {scan.windows.flatMap((w, i) =>
        w.frequencies.map((hz) => {
          const heard = carriers.filter((c) => c.hz === hz);
          const rows = suggestions.filter((r) => r.hz === hz);
          const windowStatus = () => {
            if (i > scan.progress.index) {
              if (running) {
                return "Pending";
              }
              return "Skipped";
            }
            if (running && i === scan.progress.index) {
              return "Listening…";
            }
            return "No valid DMR heard";
          };
          return (
            <div key={hz}>
              <strong>{channelMHz(hz)} MHz</strong>
              {!heard.length && <span>{windowStatus()}</span>}
              {heard.map((c) => (
                <span key={c.color}>
                  CC {c.color}
                  {c.sites.length ? " · Site " + c.sites.join(" / ") : ""}
                  {c.controls
                    ? ` · Capacity Plus · ${c.controls} reports · Last rest LSN ${c.rest}`
                    : " · DMR"}
                  {c.voice ? " · Group voice" : ""}
                </span>
              ))}
              {rows.map((r) => (
                <label key={suggestionKey(r)} data-confidence={r.confidence}>
                  <input
                    type="checkbox"
                    checked={selected.includes(suggestionKey(r))}
                    disabled={running || r.confidence === "Conflict"}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? [...selected, suggestionKey(r)]
                          : selected.filter((k) => k !== suggestionKey(r))
                      )
                    }
                  />
                  <span>
                    <b>
                      R{r.number} · CC {r.color} · {r.confidence}
                    </b>
                    <br />
                    {r.matches
                      ? `${r.matches} matched call${r.matches === 1 ? "" : "s"} · Last TG ${r.lastGroup} on LSN ${r.lastLSN}`
                      : `${r.beacons} beacons · ${r.corroborated} backed by another carrier`}
                  </span>
                </label>
              ))}
              {!!heard.length && !rows.length && <span>No assignment yet</span>}
            </div>
          );
        })
      )}
    </div>
  );
};

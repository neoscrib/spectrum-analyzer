import {Summary} from "./Summary";
import {downloadText} from "../download";
import type {ActivityRecord} from "../presets/model";

interface IPresetHistoryProps {
  history: ActivityRecord[];
  activeRecords: React.RefObject<Map<string, {id: string; start: number}>>;
  historyRef: React.RefObject<ActivityRecord[]>;
  setHistory: React.Dispatch<React.SetStateAction<ActivityRecord[]>>;
}

export const PresetHistory: React.FC<IPresetHistoryProps> = ({
  history,
  activeRecords,
  historyRef,
  setHistory
}) => {
  return (
    <details className="preset-history" open>
      <Summary>Activity history · {history.length} observations</Summary>
      <div className="preset-actions">
        <button
          onClick={() => {
            const cell = (v: string) =>
              '"' +
              (/^[=+@\-\t\r]/.test(v) ? "'" : "") +
              v.replaceAll('"', '""') +
              '"';
            downloadText(
              "spectrum-activity.csv",
              [
                "Started,Channel,Frequency Hz,Observed seconds,Peak dBFS,Code,Source,End",
                ...history.map((r) =>
                  [
                    new Date(r.started).toISOString(),
                    cell(r.name),
                    r.frequency,
                    r.duration.toFixed(3),
                    r.level.toFixed(1),
                    cell(r.code),
                    r.test ? "generated test" : "RF",
                    r.end
                  ].join(",")
                )
              ].join("\n"),
              "text/csv"
            );
          }}
        >
          Export activity CSV
        </button>
        <button
          onClick={() => {
            activeRecords.current.clear();
            historyRef.current = [];
            setHistory([]);
            try {
              localStorage.removeItem("spectrum-activity-v1");
            } catch {}
          }}
        >
          Clear history
        </button>
      </div>
      <ol>
        {history.slice(0, 60).map((r) => {
          const endLabel = () => {
            if (r.end === "active") {
              return "active";
            }
            if (r.end === "squelch") {
              return "closed";
            }
            if (r.end === "retuned") {
              return "observation interrupted";
            }
            return "stopped";
          };
          return (
            <li key={r.id}>
              <div>
                <strong>{r.name}</strong>
                <span>
                  {new Date(r.started).toLocaleTimeString()} ·{" "}
                  {(r.frequency / 1e6).toFixed(4)} MHz
                </span>
              </div>
              <div>
                <strong>
                  {r.duration.toFixed(1)} s · {endLabel()}
                </strong>
                <span>
                  {r.code || "No code detected"}
                  {r.test ? " · GENERATED TEST" : " · RF"}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      {!history.length && (
        <p className="caption">
          Carrier openings will appear here. Durations measure observed
          activity; retuning or stopping ends an observation without claiming
          the transmission ended.
        </p>
      )}
    </details>
  );
};

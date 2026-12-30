import {Summary} from "./Summary";
import type {P25AudioIssue, P25Feed} from "../p25/model";

export const timingLabels: Record<P25AudioIssue["kind"], string> = {
  late: "Late delivery",
  gap: "Decoded gap",
  backlog: "Backlog reset",
  concealment: "Phase I concealment"
};
interface IP25AudioTimingProps {
  feed: P25Feed;
}

export const P25AudioTiming: React.FC<IP25AudioTimingProps> = ({feed}) => {
  const timing = feed.timing ?? [];

  return (
    <details className="p25-history">
      <Summary>
        Audio timing{timing.length ? ` · ${timing.length} recent` : ""}
      </Summary>
      <p className="caption">
        {timing.length
          ? "The last 20 events show late packets, gaps in decoded audio and playback resets. Phase I concealment totals the time repeated or muted within a packet."
          : "No timing issues logged during playback this session."}
      </p>
      {timing.length > 0 && (
        <div className="p25-table-scroll">
          <table aria-label="P25 Trunking audio timing">
            <thead>
              <tr>
                <th>Time (session)</th>
                <th>Talkgroup</th>
                <th>Observation</th>
                <th>Duration</th>
              </tr>
            </thead>
            <tbody>
              {timing.map((e, i) => (
                <tr key={i}>
                  <td>{e.time.toFixed(2)} s</td>
                  <td>{e.talkgroup}</td>
                  <td>{timingLabels[e.kind]}</td>
                  <td>{e.milliseconds} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
};

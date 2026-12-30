import type {NxdnBatch} from "../nxdn/model";
import {
  receiveUTC,
  suppressionLabels,
  type DmrBatch,
  type DmrCall
} from "../dmr/model";
import {DmrTarget} from "./DmrTarget";
import {DmrCaller} from "./DmrCaller";

interface IDmrRecentCallsProps {
  calls: DmrCall[];
  batch: DmrBatch | NxdnBatch | null;
  channels?: number[] | undefined;
  nameOf: (n: number) => string;
  following: boolean;
  names: Record<number, string>;
}

export const DmrRecentCalls: React.FC<IDmrRecentCallsProps> = ({
  calls,
  batch,
  channels,
  nameOf,
  following,
  names
}) => {
  return (
    <section className="p25-history" aria-label="Recent calls">
      <h3>
        Recent calls <span>· {calls.length}</span>
      </h3>
      <div className="p25-table-scroll">
        <table aria-label={channels ? "Recent NXDN calls" : "Recent DMR calls"}>
          <thead>
            <tr>
              {[
                batch?.referenceTime ? "Time (UTC)" : "Time (session)",
                "Channel",
                channels ? "RAN" : "CC",
                "Destination",
                "Alias",
                "Radio",
                "Duration",
                "Voice"
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {calls.map((c) => {
              const utc = receiveUTC(batch?.referenceTime, c.start);
              const privacyLabel = () => {
                if (c.Suppression) {
                  return suppressionLabels[c.Suppression];
                }
                if (c.bursts) {
                  return "Unencrypted";
                }
                return "Header only";
              };
              return (
                <tr key={c.ID}>
                  <td title={utc}>
                    {utc ? utc.slice(11, 19) + "Z" : c.start.toFixed(1) + " s"}
                  </td>
                  <td>
                    {channels
                      ? (c.frequency / 1e6).toFixed(5) + " MHz"
                      : nameOf(c.Lane)}
                    {following &&
                      " · " + (c.frequency / 1e6).toFixed(5) + " MHz"}
                  </td>
                  <td>{c.color ?? "—"}</td>
                  <td>
                    <DmrTarget call={c} />
                  </td>
                  <td className="p25-history-alias">
                    {c.Group ? names[c.Target] || "—" : "Individual"}
                  </td>
                  <td>
                    <DmrCaller call={c} />
                  </td>
                  <td>{(c.last - c.start).toFixed(1)} s</td>
                  <td title={c.Reason ?? c.concealed + " concealed frames"}>
                    {c.Emergency ? "Emergency · " : ""}
                    {privacyLabel()}
                  </td>
                </tr>
              );
            })}
            {!calls.length && (
              <tr>
                <td colSpan={8} className="p25-now-empty">
                  No calls received yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};

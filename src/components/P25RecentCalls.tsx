import {P25RadioId} from "./P25RadioId";
import {encryptionLabel} from "../p25/encryption";
import {mhz, type RecentCall} from "../p25/recent-calls";
import type {TalkgroupRule, P25Config} from "../p25/model";

interface IP25RecentCallsProps {
  recentCalls: RecentCall[];
  active: boolean;
  generation: number;
  resolve: (id: number) => TalkgroupRule | undefined;
  config: P25Config;
}

export const P25RecentCalls: React.FC<IP25RecentCallsProps> = ({
  recentCalls,
  active,
  generation,
  resolve,
  config
}) => {
  return (
    <section className="p25-history" aria-label="Recent calls">
      <h3>
        Recent calls{" "}
        <span>
          · {recentCalls.length} {recentCalls.length === 1 ? "call" : "calls"}
          {!active ? " · stopped" : ""}
        </span>
      </h3>
      <div className="p25-table-scroll">
        <table aria-label="Recent P25 Trunking calls">
          <thead>
            <tr>
              <th title="First observed">Time (UTC)</th>
              <th title="First observation through last voice frame, or last grant for grant-only calls">
                Duration
              </th>
              <th>Talkgroup</th>
              <th>Alias</th>
              <th>Frequency (MHz)</th>
              <th>Radio ID</th>
              <th>Event</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {recentCalls.map((e) => (
              <tr key={`${generation}:${e.id}`} title={e.message || undefined}>
                <td>
                  <time dateTime={e.startedUtc} title={e.startedUtc}>
                    {e.startedUtc.slice(11, 19)}Z
                  </time>
                </td>
                <td>{(e.end - e.start).toFixed(1)} s</td>
                <td>{e.talkgroup}</td>
                <td className="p25-history-alias">
                  {resolve(e.talkgroup)?.name || "Unlisted"}
                </td>
                <td>{mhz(e.frequency)}</td>
                <td>
                  <P25RadioId id={e.source} />
                </td>
                <td>{e.kind}</td>
                <td>
                  {encryptionLabel(e.encrypted)}
                  {!(resolve(e.talkgroup)?.listen ?? config.defaultListen)
                    ? " · muted"
                    : ""}
                </td>
              </tr>
            ))}
            {!recentCalls.length && (
              <tr>
                <td colSpan={8}>Waiting for call activity…</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};

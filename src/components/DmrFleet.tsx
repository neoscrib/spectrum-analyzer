import type {groupFleet} from "../dmr/model";
import {fmt, channel, accuracy} from "./dmr-format";

export const columns = [
  "Fleet device",
  "Protocol",
  "Last seen",
  "Position UTC",
  "Speed",
  "Course",
  "Accuracy / radius",
  "Channel (MHz)",
  "State",
  "Message"
];
interface IDmrFleetProps {
  query: string;
  setQuery: React.Dispatch<React.SetStateAction<string>>;
  sort: {column: number; asc: boolean};
  setSort: React.Dispatch<React.SetStateAction<{column: number; asc: boolean}>>;
  fleet: ReturnType<typeof groupFleet>;
  selected: string | null;
  setSelected: React.Dispatch<React.SetStateAction<string | null>>;
  labels: Record<string, string>;
  now: number;
}

export const DmrFleet: React.FC<IDmrFleetProps> = ({
  query,
  setQuery,
  sort,
  setSort,
  fleet,
  selected,
  setSelected,
  labels,
  now
}) => {
  return (
    <>
      <div className="ais-toolbar ais-filter">
        <label>
          Filter fleet
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Radio ID, label or protocol…"
          />
        </label>
      </div>
      <div className="ais-table-scroll">
        <table className="ais-table" data-testid="dmr-fleet">
          <thead>
            <tr>
              {columns.map((c, i) => {
                const sortIndicator = () => {
                  if (sort.column === i) {
                    if (sort.asc) {
                      return " ↑";
                    }
                    return " ↓";
                  }
                  return "";
                };
                return (
                  <th key={c}>
                    <button
                      className="ais-sort"
                      onClick={() =>
                        setSort({
                          column: i,
                          asc: sort.column === i ? !sort.asc : true
                        })
                      }
                    >
                      {c}
                      {sortIndicator()}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {fleet.map(({latest: v, stale}) => {
              const positionState = () => {
                if (stale) {
                  return "Stale";
                }
                if (v.positionUTC || v.elapsedCode !== undefined) {
                  return "Current";
                }
                return "Recent RX";
              };
              return (
                <tr
                  key={v.id}
                  className={v.id === selected ? "selected" : ""}
                  onClick={() => setSelected(v.id)}
                >
                  <td>
                    <button className="ais-mmsi">
                      {labels[v.id] ? labels[v.id] + " · " : ""}
                      {v.id}
                    </button>
                  </td>
                  <td>{v.protocol}</td>
                  <td title={v.receivedUTC}>
                    {Math.max(0, now - v.at).toFixed(1)} s ago
                  </td>
                  <td>{v.positionUTC ?? "—"}</td>
                  <td>{fmt(v.speed, " m/s")}</td>
                  <td>{fmt(v.heading, "°")}</td>
                  <td>{accuracy(v)}</td>
                  <td>{channel(v)}</td>
                  <td>{positionState()} · verified</td>
                  <td>{v.status}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!fleet.length && (
        <p className="caption">
          No matching verified positions. Only confirmed, unprotected reports
          with valid coordinates appear here.
        </p>
      )}
    </>
  );
};

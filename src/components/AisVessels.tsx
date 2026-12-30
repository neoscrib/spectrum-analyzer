import {navStatuses, vesselType, type AisOptions} from "../ais/model";
import type {useAisVessels} from "./useAisVessels";
import {formatAisNumber} from "./ais-format";

interface IAisVesselsProps {
  selected: string | null;
  setSelected: React.Dispatch<React.SetStateAction<string | null>>;
  now: number;
  o: AisOptions;
  view: ReturnType<typeof useAisVessels>;
}

export const AisVessels: React.FC<IAisVesselsProps> = ({
  selected,
  setSelected,
  now,
  o,
  view
}) => {
  const {
    filter,
    setFilter,
    kind,
    setKind,
    sort,
    descending,
    setDescending,
    setSort,
    rows,
    distance,
    field,
    location
  } = view;
  const summaryColumns = [
    ["mmsi", "MMSI"],
    ["name", "Vessel name"],
    ["type", "Type"],
    ["speed", "Speed"],
    ["course", "Course"],
    ["", "Navigation"],
    ["", "Destination"],
    ["distance", "Distance"],
    ["", "Bearing"],
    ["last", "Last seen"]
  ];

  return (
    <>
      <div className="ais-toolbar ais-filter">
        <label>
          Filter vessels
          <input
            aria-label="Filter AIS vessels"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="MMSI, name, callsign or destination"
          />
        </label>
        <label>
          Entity
          <select
            aria-label="AIS entity filter"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="all">All entities</option>
            <option value="ship">Ships</option>
            <option value="base">Base stations</option>
            <option value="aid">Navigation aids</option>
            <option value="sar">SAR aircraft</option>
            <option value="unknown">Unknown</option>
          </select>
        </label>
      </div>
      <div className="ais-table-scroll">
        <table className="ais-table" data-testid="ais-vessels">
          <thead>
            <tr>
              {summaryColumns.map(([key, label]) => {
                const sortIndicator = () => {
                  if (sort === key) {
                    if (descending) {
                      return " ↓";
                    }
                    return " ↑";
                  }
                  return "";
                };
                return (
                  <th key={label}>
                    {key ? (
                      <button
                        className="ais-sort"
                        onClick={() => {
                          if (sort === key) {
                            setDescending(!descending);
                          } else {
                            setSort(key);
                            setDescending(key === "last");
                          }
                        }}
                      >
                        {label}
                        {sortIndicator()}
                      </button>
                    ) : (
                      label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => {
              const dist = distance(v);
              const status = field(v, "navStatus");
              const pos = location(v);
              const stationType = () => {
                if (v.kind === "ship") {
                  return vesselType(field(v, "shipType"));
                }
                if (v.kind === "base") {
                  return "Base station";
                }
                if (v.kind === "aid") {
                  return "Navigation aid";
                }
                if (v.kind === "sar") {
                  return "SAR aircraft";
                }
                return "Unknown";
              };
              return (
                <tr
                  key={v.mmsi}
                  data-mmsi={v.mmsi}
                  className={v.mmsi === selected ? "selected" : ""}
                  onClick={() => setSelected(v.mmsi)}
                >
                  <td>
                    <button
                      className="ais-mmsi"
                      onClick={(event) => {
                        event.stopPropagation();
                        setSelected(v.mmsi);
                      }}
                    >
                      {v.mmsi}
                    </button>
                    {!pos && (
                      <small className="ais-no-position">
                        No current position
                      </small>
                    )}
                  </td>
                  <td>{field(v, "name") ?? "—"}</td>
                  <td>{stationType()}</td>
                  <td>
                    {formatAisNumber(field(v, "sog"))}
                    {field(v, "speedOverRange") ? "+" : ""} kn
                  </td>
                  <td>{formatAisNumber(field(v, "cog"))}°</td>
                  <td>
                    {status == null
                      ? "—"
                      : (navStatuses.at(status) ?? `Status ${status}`)}
                  </td>
                  <td>{field(v, "destination") ?? "—"}</td>
                  <td>{dist ? `${formatAisNumber(dist.distance)} NM` : "—"}</td>
                  <td>{dist ? `${formatAisNumber(dist.bearing, 0)}°` : "—"}</td>
                  <td>{formatAisNumber(Math.max(0, now - v.lastSeen), 0)} s</td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={10}>
                  No matching vessels. Reception depends on AIS transmitters
                  within VHF radio range.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="caption">
        {rows.length} shown · latest {o.positionSeconds} s positions ·{" "}
        {o.staticSeconds / 3600} h static-field freshness · up to 512 entities
        and 256 trail points each. Stale fields appear as —.
      </p>{" "}
    </>
  );
};

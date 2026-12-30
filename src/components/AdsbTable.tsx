import {useMemo, useState} from "react";
import {distanceBearing, field, type Aircraft} from "../adsb/model";
import type {Settings} from "../model";
import {methods, formatAdsbNumber} from "./adsb-format";

interface IAdsbTableProps {
  now: number;
  aircraft: Aircraft[];
  selected: string | null;
  select: (id: string) => void;
  settings: Settings;
}

export const AdsbTable: React.FC<IAdsbTableProps> = ({
  now,
  aircraft,
  selected,
  select,
  settings
}) => {
  const [sort, setSort] = useState("last");
  const [descending, setDescending] = useState(true);
  const rows = useMemo(() => {
    const value = (a: Aircraft): number | string => {
      const distance =
        settings.adsb.receiver && a.position && now - a.position.at <= 15
          ? distanceBearing(settings.adsb.receiver, a.position)
          : null;
      switch (sort) {
        case "icao":
          return a.address;
        case "callsign":
          return field(a, "callsign", now) ?? "";
        case "altitude":
          return (
            field(a, "baroAltitude", now) ??
            field(a, "gnssAltitude", now) ??
            -Infinity
          );
        case "speed":
          return field(a, "groundSpeed", now) ?? -Infinity;
        case "track":
          return field(a, "headingType", now) === 1
            ? (field(a, "heading", now) ?? -Infinity)
            : -Infinity;
        case "distance":
          return distance?.distance ?? Infinity;
        case "bearing":
          return distance?.bearing ?? Infinity;
        case "messages":
          return a.messages;
        default:
          return a.lastSeen;
      }
    };
    return [...aircraft].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      return (
        (typeof x === "string" && typeof y === "string"
          ? x.localeCompare(y)
          : Number(x) - Number(y)) * (descending ? -1 : 1)
      );
    });
  }, [aircraft, now, sort, descending, settings.adsb.receiver]);
  const sortButton = (id: string, label: string) => {
    const sortIndicator = () => {
      if (sort === id) {
        if (descending) {
          return " ↓";
        }
        return " ↑";
      }
      return "";
    };
    return (
      <button
        onClick={() => {
          if (sort === id) {
            setDescending(!descending);
          } else {
            setSort(id);
            setDescending(false);
          }
        }}
        aria-label={`Sort by ${label}`}
      >
        {label}
        {sortIndicator()}
      </button>
    );
  };

  return (
    <div className="adsb-table-scroll">
      <table className="adsb-table">
        <thead>
          <tr>
            {(
              [
                ["icao", "ICAO / address"],
                ["callsign", "Callsign"],
                ["altitude", "Altitude ft"],
                ["speed", "Speed kt"],
                ["track", "Track °"],
                ["distance", "Distance NM"],
                ["bearing", "Bearing °"],
                ["last", "Last seen"],
                ["messages", "Messages"]
              ] as const
            ).map(([id, name]) => {
              const sortDirection = () => {
                if (sort === id) {
                  if (descending) {
                    return "descending";
                  }
                  return "ascending";
                }
                return "none";
              };
              return (
                <th key={id} aria-sort={sortDirection()}>
                  {sortButton(id, name)}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => {
            const pos =
              a.position && now - a.position.at <= 15 ? a.position : null;
            const range =
              pos && settings.adsb.receiver
                ? distanceBearing(settings.adsb.receiver, pos)
                : null;
            return (
              <tr
                key={a.id}
                data-testid="adsb-aircraft"
                className={a.id === selected ? "selected" : ""}
                onClick={() => select(a.id)}
              >
                <td>
                  <button
                    className="adsb-select"
                    onClick={(event) => {
                      event.stopPropagation();
                      select(a.id);
                    }}
                  >
                    {a.address}
                    {!a.icao ? " · non-ICAO" : ""}
                  </button>
                  <small>
                    {pos ? methods[pos.method] : "Position unavailable"}
                  </small>
                </td>
                <td>{field(a, "callsign", now)?.trim() || "—"}</td>
                <td>
                  {formatAdsbNumber(
                    field(a, "baroAltitude", now) ??
                      field(a, "gnssAltitude", now)
                  )}
                </td>
                <td>{formatAdsbNumber(field(a, "groundSpeed", now), 1)}</td>
                <td>
                  {formatAdsbNumber(
                    field(a, "headingType", now) === 1
                      ? field(a, "heading", now)
                      : undefined,
                    1
                  )}
                </td>
                <td>{formatAdsbNumber(range?.distance, 1)}</td>
                <td>{formatAdsbNumber(range?.bearing)}</td>
                <td>{formatAdsbNumber(Math.max(0, now - a.lastSeen), 1)} s</td>
                <td>
                  {a.messages.toLocaleString()}
                  {a.corrected > 0 && <small>{a.corrected} corrected</small>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

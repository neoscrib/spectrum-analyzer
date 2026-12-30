import {parseRecord} from "../json";
import {useMemo, useState} from "react";
import {
  groupFleet,
  type DmrOptions,
  type DmrBatch,
  type Observation
} from "../dmr/model";
import {channel, accuracy} from "./dmr-format";

export interface DmrFleetState {
  labels: Record<string, string>;
  saveLabels: (next: Record<string, string>) => void;
  fleet: {latest: Observation; trail: Observation[]; stale: boolean}[];
  chosen: Observation | undefined;
  setSelected: React.Dispatch<React.SetStateAction<string | null>>;
  query: string;
  setQuery: React.Dispatch<React.SetStateAction<string>>;
  sort: {column: number; asc: boolean};
  setSort: React.Dispatch<React.SetStateAction<{column: number; asc: boolean}>>;
  selected: string | null;
}

export const readLabels = (): Record<string, string> => {
  try {
    const labels = parseRecord(localStorage.getItem(labelKey) ?? "{}");
    return Object.fromEntries(
      Object.entries(labels)
        .filter(
          (entry): entry is [string, string] =>
            /^\d{1,8}$/.test(entry[0]) &&
            typeof entry[1] === "string" &&
            entry[1].length <= 64
        )
        .slice(-1024)
    );
  } catch {
    return {};
  }
};
export const labelKey = "spectrum.dmr.labels.v1";
export const sortValue = (
  o: Observation,
  index: number,
  stale: boolean
): string | number | undefined => {
  return [
    o.radio,
    o.protocol,
    o.at,
    o.positionUTC,
    o.speed,
    o.heading,
    accuracy(o),
    channel(o),
    Number(stale),
    o.status
  ].at(index);
};
interface DmrFleetOptions {
  b: DmrBatch | null;
  now: number;
  o: DmrOptions;
}

export const useDmrFleet = ({b, now, o}: DmrFleetOptions): DmrFleetState => {
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [labels, setLabels] = useState(readLabels);
  const saveLabels = (next: Record<string, string>) => {
    setLabels(next);
    try {
      localStorage.setItem(labelKey, JSON.stringify(next));
    } catch {
      /* session-only */
    }
  };
  const [sort, setSort] = useState({column: 2, asc: false});
  const fleet = useMemo(
    () =>
      groupFleet(b?.observations ?? [], now, o)
        .filter(({latest: v}) =>
          [v.id, labels[v.id], v.protocol, v.status]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase())
        )
        .sort((x, y) => {
          const a = sortValue(x.latest, sort.column, x.stale);
          const b = sortValue(y.latest, sort.column, y.stale);
          if (a === undefined) {
            return b === undefined ? 0 : 1;
          }
          if (b === undefined) {
            return -1;
          }
          const compareValues = () => {
            if (a < b) {
              return -1;
            }
            if (a > b) {
              return 1;
            }
            return 0;
          };
          return (sort.asc ? 1 : -1) * compareValues();
        }),
    [b, now, o, query, sort, labels]
  );
  const chosen = fleet.find(({latest}) => latest.id === selected)?.latest;

  return {
    labels,
    saveLabels,
    fleet,
    chosen,
    setSelected,
    query,
    setQuery,
    sort,
    setSort,
    selected
  };
};

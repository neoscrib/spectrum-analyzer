import {useMemo, useState} from "react";
import {distanceBearing} from "../adsb/model";
import {
  vesselType,
  type AisBatch,
  type AisOptions,
  type Vessel,
  type AisFields
} from "../ais/model";
import {aisField, aisPosition} from "../ais/tracker";

interface AisVesselsOptions {
  now: number;
  o: AisOptions;
  b: AisBatch | null;
}

const vesselData = (now: number, o: AisOptions) => {
  const field = <K extends keyof AisFields>(v: Vessel, k: K) =>
    aisField(v, k, now, o);
  const location = (v: Vessel) => aisPosition(v, now, o);
  const distance = (v: Vessel) => {
    const pos = location(v);
    return o.receiver && pos ? distanceBearing(o.receiver, pos) : null;
  };
  return {field, location, distance};
};

interface VesselView extends ReturnType<typeof vesselData> {
  rows: Vessel[];
  filter: string;
  setFilter: (value: string) => void;
  kind: string;
  setKind: (value: string) => void;
  sort: string;
  setSort: (key: string) => void;
  descending: boolean;
  setDescending: React.Dispatch<React.SetStateAction<boolean>>;
}

export const useAisVessels = ({now, o, b}: AisVesselsOptions): VesselView => {
  const [filter, setFilter] = useState("");
  const [kind, setKind] = useState("all");
  const [sort, setSort] = useState("last");
  const [descending, setDescending] = useState(true);
  const {field, location, distance} = useMemo(
    () => vesselData(now, o),
    [now, o]
  );
  const rows = useMemo(() => {
    const search = filter.toLowerCase().trim();
    const vessels = (b?.vessels ?? []).filter(
      (v) =>
        now - v.lastSeen <= o.expireSeconds &&
        (kind === "all" || v.kind === kind) &&
        (!search ||
          `${v.mmsi} ${field(v, "name") ?? ""} ${field(v, "callsign") ?? ""} ${field(v, "destination") ?? ""}`
            .toLowerCase()
            .includes(search))
    );
    const value = (v: Vessel): number | string | undefined => {
      if (sort === "name") {
        return field(v, "name") ?? undefined;
      }
      if (sort === "type") {
        return v.kind === "ship" ? vesselType(field(v, "shipType")) : v.kind;
      }
      if (sort === "speed") {
        return field(v, "sog") ?? undefined;
      }
      if (sort === "course") {
        return field(v, "cog") ?? undefined;
      }
      if (sort === "distance") {
        return distance(v)?.distance;
      }
      if (sort === "mmsi") {
        return v.mmsi;
      }
      return v.lastSeen;
    };
    return vessels.sort((a, b) => {
      const x = value(a);
      const y = value(b);
      if (x === undefined) {
        return y === undefined ? 0 : 1;
      }
      if (y === undefined) {
        return -1;
      }
      return (
        (typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y))) * (descending ? -1 : 1) ||
        a.mmsi.localeCompare(b.mmsi)
      );
    });
  }, [b, filter, kind, sort, descending, o, now, distance, field]);

  return {
    rows,
    location,
    field,
    filter,
    setFilter,
    kind,
    setKind,
    sort,
    descending,
    setDescending,
    setSort,
    distance
  };
};

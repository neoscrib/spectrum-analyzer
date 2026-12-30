import {useState} from "react";
import {TrackingMap, type MapEntity} from "./TrackingMap";
import type {AisOptions} from "../ais/model";
import type {useAisVessels} from "./useAisVessels";
import {formatAisNumber} from "./ais-format";

interface IAisMapProps {
  now: number;
  o: AisOptions;
  selected: string | null;
  setSelected: React.Dispatch<React.SetStateAction<string | null>>;
  view: Pick<ReturnType<typeof useAisVessels>, "rows" | "location" | "field">;
}

export const AisMap: React.FC<IAisMapProps> = ({
  now,
  o,
  selected,
  setSelected,
  view
}) => {
  const {rows, location, field} = view;
  const [tiles, setTiles] = useState(true);
  const [rings, setRings] = useState(true);
  const [follow, setFollow] = useState(false);
  const [fit, setFit] = useState(0);
  const entities: MapEntity[] = rows.flatMap((v) => {
    const position = location(v);
    if (!position) {
      return [];
    }
    const heading = field(v, "heading") ?? field(v, "cog") ?? undefined;
    const markerColor = () => {
      if (v.kind === "ship") {
        return "#91e5c0";
      }
      if (v.kind === "base") {
        return "#e7bb7e";
      }
      if (v.kind === "aid") {
        return "#b79aee";
      }
      return "#87c6ee";
    };
    const markerShape = () => {
      if (v.kind === "base") {
        return "base";
      }
      if (v.kind === "aid") {
        return "aid";
      }
      if (v.kind === "sar") {
        return "plane";
      }
      if (v.kind === "unknown") {
        return "dot";
      }
      return "ship";
    };
    return [
      {
        ...position,
        id: v.mmsi,
        label: `${field(v, "name") ?? v.mmsi} · ${v.kind} · ${formatAisNumber(field(v, "sog"))} kn`,
        heading,
        color: markerColor(),
        shape: markerShape(),
        trail: v.trail.filter((t) => now - t.at <= o.historySeconds)
      }
    ];
  });

  return (
    <>
      <div className="ais-toolbar">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={tiles}
            onChange={(e) => setTiles(e.target.checked)}
          />
          OpenStreetMap tiles
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={rings}
            onChange={(e) => setRings(e.target.checked)}
          />
          Range rings
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => setFollow(e.target.checked)}
          />
          Follow selected vessel
        </label>
        <button className="button" onClick={() => setFit(fit + 1)}>
          Fit visible vessels
        </button>
      </div>
      <TrackingMap
        entities={entities}
        receiver={o.receiver}
        selected={selected}
        onSelect={setSelected}
        tiles={tiles}
        ringDistances={rings ? [o.rangeNm / 4, o.rangeNm / 2, o.rangeNm] : []}
        follow={follow}
        fit={fit}
        label="Vessel map"
      />{" "}
    </>
  );
};

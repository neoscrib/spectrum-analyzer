import {useEffect, useMemo, useState} from "react";
import {TrackingMap, type MapEntity} from "./TrackingMap";
import type {groupFleet, DmrOptions, Observation} from "../dmr/model";

interface IDmrMapProps {
  fleet: ReturnType<typeof groupFleet>;
  labels: Record<string, string>;
  o: DmrOptions;
  chosen: Observation | undefined;
  setSelected: React.Dispatch<React.SetStateAction<string | null>>;
}

export const DmrMap: React.FC<IDmrMapProps> = ({
  fleet,
  labels,
  o,
  chosen,
  setSelected
}) => {
  const [showMap, setMap] = useState(true);
  const [tiles, setTiles] = useState(false);
  const [rings, setRings] = useState(true);
  const [trails, setTrails] = useState(true);
  const [follow, setFollow] = useState(false);
  const [fit, setFit] = useState(0);
  const entities: MapEntity[] = useMemo(
    () =>
      showMap
        ? fleet.map(({latest: v, trail, stale}) => ({
            ...v,
            label: [labels[v.id], v.id, v.protocol, stale ? "stale" : ""]
              .filter(Boolean)
              .join(" · "),
            color: stale ? "#8995a0" : "#81e4c3",
            shape: v.heading === undefined ? "dot" : "arrow",
            trail: trails ? trail : []
          }))
        : [],
    [fleet, trails, labels, showMap]
  );
  const visible = entities.length > 0;
  useEffect(() => {
    if (visible) {
      setFit((n) => n + 1);
    }
  }, [visible]);

  return (
    <>
      <div className="nfm-heading">
        <h2>
          Fleet <small>{fleet.length} visible</small>
        </h2>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={showMap}
            onChange={(e) => setMap(e.target.checked)}
          />
          Show map
        </label>
      </div>
      {!o.classify && (
        <p className="caption">
          Enable application identification in decoder settings to extract
          positions.
        </p>
      )}
      {showMap && (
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
                checked={trails}
                onChange={(e) => setTrails(e.target.checked)}
              />
              Trails
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={rings}
                disabled={!o.receiver}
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
              Follow selected
            </label>
            <button
              className="button"
              disabled={!entities.length && !o.receiver}
              onClick={() => setFit((n) => n + 1)}
            >
              Fit visible fleet
            </button>
          </div>
          <TrackingMap
            entities={entities}
            receiver={o.receiver}
            selected={chosen?.id ?? null}
            onSelect={setSelected}
            tiles={tiles}
            ringDistances={rings ? [1, 5, 10] : []}
            follow={follow}
            fit={fit}
            label="DMR fleet map"
          />
          <p className="caption">
            Green shows current reports. Gray indicates stale data. Arrows show
            reported direction. Set receiver coordinates above for 1, 5 and 10
            NM rings.
          </p>
        </>
      )}
    </>
  );
};

import {InlineSelect} from "./InlineSelect";
import {useState} from "react";
import {AdsbMap} from "./AdsbMap";
import type {Aircraft} from "../adsb/model";
import type {Settings} from "../model";

interface IAdsbMapViewProps {
  aircraft: Aircraft[];
  now: number;
  selected: string | null;
  select: (id: string) => void;
  settings: Settings;
}

export const AdsbMapView: React.FC<IAdsbMapViewProps> = ({
  aircraft,
  now,
  selected,
  select,
  settings
}) => {
  const [tiles, setTiles] = useState(true);
  const [rings, setRings] = useState(true);
  const [follow, setFollow] = useState(false);
  const [fit, setFit] = useState(0);
  const [trailSeconds, setTrailSeconds] = useState(120);

  return (
    <>
      <div className="adsb-map-controls">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={tiles}
            onChange={(e) => setTiles(e.target.checked)}
          />{" "}
          OpenStreetMap tiles
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={rings}
            onChange={(e) => setRings(e.target.checked)}
          />{" "}
          Range rings
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => setFollow(e.target.checked)}
          />{" "}
          Follow selected aircraft
        </label>
        <label>
          Trails
          <InlineSelect
            aria-label="Aircraft trail duration"
            value={trailSeconds}
            onChange={(e) => setTrailSeconds(Number(e.target.value))}
          >
            <option value={0}>Off</option>
            <option value={60}>1 minute</option>
            <option value={120}>2 minutes</option>
            <option value={600}>10 minutes</option>
          </InlineSelect>
        </label>
        <button className="button secondary" onClick={() => setFit(fit + 1)}>
          Fit aircraft
        </button>
      </div>
      <p className="caption">
        OpenStreetMap background tiles require internet. Aircraft decoding,
        positions and trails work offline. No tile downloads for offline use.{" "}
        <a
          href="https://www.openstreetmap.org/fixthemap"
          target="_blank"
          rel="noreferrer"
        >
          Report a map issue
        </a>
      </p>
      <AdsbMap
        aircraft={aircraft}
        now={now}
        receiver={settings.adsb.receiver}
        selected={selected}
        onSelect={select}
        tiles={tiles}
        rings={rings}
        follow={follow}
        trailSeconds={trailSeconds}
        fit={fit}
      />
      <p className="caption">
        Altitude colors: <span style={{color: "#59d3a8"}}>below 10,000 ft</span>{" "}
        · <span style={{color: "#65adf5"}}>10,000–25,000 ft</span> ·{" "}
        <span style={{color: "#be96ff"}}>above 25,000 ft</span>. Dots indicate
        unavailable ground track. Positions older than 15 s are hidden; aircraft
        expire from the active list after 60 s.
      </p>{" "}
    </>
  );
};

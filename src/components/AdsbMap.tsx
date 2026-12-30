import {TrackingMap, type MapEntity} from "./TrackingMap";
import {field, type Aircraft, type ReceiverLocation} from "../adsb/model";

interface IAdsbMapProps {
  aircraft: Aircraft[];
  now: number;
  receiver: ReceiverLocation | null;
  selected: string | null;
  onSelect: (id: string) => void;
  tiles: boolean;
  rings: boolean;
  follow: boolean;
  trailSeconds: number;
  fit: number;
}
export const AdsbMap: React.FC<IAdsbMapProps> = (p) => {
  const entities: MapEntity[] = p.aircraft.flatMap((a) => {
    const pos = a.position;
    if (!pos || p.now - pos.at > 15 || p.now - a.lastSeen > 60) {
      return [];
    }
    const heading =
      field(a, "headingType", p.now) === 1
        ? field(a, "heading", p.now)
        : undefined;
    const altitude =
      field(a, "baroAltitude", p.now) ?? field(a, "gnssAltitude", p.now);
    let color;
    if (altitude === undefined) {
      color = "#adb8c2";
    } else if (altitude < 10000) {
      color = "#59d3a8";
    } else if (altitude < 25000) {
      color = "#65adf5";
    } else {
      color = "#be96ff";
    }
    return [
      {
        id: a.id,
        lat: pos.lat,
        lon: pos.lon,
        heading,
        color,
        shape: heading === undefined ? "dot" : "plane",
        label: `${field(a, "callsign", p.now)?.trim() || a.address} · ${altitude === undefined ? "altitude unavailable" : `${Math.round(altitude).toLocaleString()} ft`}`,
        trail: a.trail.filter((t) => p.now - t.at <= p.trailSeconds)
      }
    ];
  });

  return (
    <TrackingMap
      entities={entities}
      receiver={p.receiver}
      selected={p.selected}
      onSelect={p.onSelect}
      tiles={p.tiles}
      ringDistances={p.rings ? [25, 50, 100, 150, 200] : []}
      follow={p.follow}
      fit={p.fit}
      label="Aircraft map"
    />
  );
};

import {own} from "../own";
import {useEffect, useRef} from "react";
import L from "leaflet";
import {useLeafletMap} from "./useLeafletMap";
import {distanceBearing, type ReceiverLocation} from "../adsb/model";

export interface MapEntity extends ReceiverLocation {
  id: string;
  label: string;
  color: string;
  heading?: number | undefined;
  shape: "arrow" | "plane" | "ship" | "base" | "aid" | "dot";
  trail: ReceiverLocation[];
}
export interface ITrackingMapProps {
  entities: MapEntity[];
  receiver: ReceiverLocation | null;
  selected: string | null;
  onSelect: (id: string) => void;
  tiles: boolean;
  ringDistances: number[];
  follow: boolean;
  fit: number;
  label: string;
}
const shapes = {
  plane:
    '<path d="M12 1 14 9 22 15 22 17 14 14 14 20 17 22 17 23 12 22 7 23 7 22 10 20 10 14 2 17 2 15 10 9Z"/>',
  arrow: '<path d="M12 1 21 22 12 17 3 22Z"/>',
  ship: '<path d="M12 1 19 12 18 22H6L5 12Z"/>',
  base: '<path d="M3 21V10H8V4H16V10H21V21ZM10 8H14V12H10Z"/>',
  aid: '<path d="M12 2 21 12 12 22 3 12Z"/>',
  dot: '<circle cx="12" cy="12" r="6"/>'
};
/** Shared local geographic overlay. Tiles are optional; labels use textContent
 * because aircraft/vessel identifiers and names come from untrusted RF data. */
export const TrackingMap: React.FC<ITrackingMapProps> = (p) => {
  const {root, map} = useLeafletMap(
    p.receiver ? [p.receiver.lat, p.receiver.lon] : [39, -98],
    p.receiver ? 7 : 4,
    p.tiles
  );
  const entries = useRef(
    new Map<
      string,
      {
        marker: L.Marker;
        trail: L.Polyline;
        html?: string;
        label?: string;
        points?: string;
        color?: string;
      }
    >()
  );
  const select = useRef(p.onSelect);
  select.current = p.onSelect;
  useEffect(() => {
    const m = map.current!;
    const grid = L.layerGroup();
    for (let lat = -80; lat <= 80; lat += 10) {
      L.polyline(
        [
          [lat, -180],
          [lat, 180]
        ],
        {weight: 1, color: "#566570", opacity: 0.22, interactive: false}
      ).addTo(grid);
    }
    for (let lon = -180; lon <= 180; lon += 10) {
      L.polyline(
        [
          [-85, lon],
          [85, lon]
        ],
        {weight: 1, color: "#566570", opacity: 0.22, interactive: false}
      ).addTo(grid);
    }
    grid.addTo(m);
    return () => {
      entries.current.clear();
    };
  }, []);
  const ringKey = p.ringDistances.join(",");
  useEffect(() => {
    if (!map.current || !p.receiver) {
      return;
    }
    const location: L.LatLngExpression = [p.receiver.lat, p.receiver.lon];
    const group = L.layerGroup();
    L.circleMarker(location, {
      radius: 5,
      color: "#f3b966",
      weight: 3,
      fillOpacity: 1
    })
      .bindTooltip("Receiver")
      .addTo(group);
    for (const nm of p.ringDistances) {
      L.circle(location, {
        radius: nm * 1852,
        color: "#d4a968",
        weight: 1,
        fill: false,
        opacity: 0.5
      })
        .bindTooltip(`${Number(nm.toFixed(2))} NM`)
        .addTo(group);
    }
    group.addTo(map.current);
    return () => {
      group.remove();
    };
  }, [p.receiver, ringKey]);
  useEffect(() => {
    const m = map.current;
    if (!m) {
      return;
    }
    const active = new Set<string>();
    for (const e of p.entities) {
      if (Math.abs(e.lat) > 85) {
        continue;
      }
      active.add(e.id);
      let entry = entries.current.get(e.id);
      if (!entry) {
        entry = {
          marker: L.marker([e.lat, e.lon]),
          trail: L.polyline([], {weight: 2, opacity: 0.6})
        };
        entry.marker.on("click", () => select.current(e.id));
        entry.trail.addTo(m);
        entry.marker.addTo(m);
        entries.current.set(e.id, entry);
      }
      const heading = Number.isFinite(e.heading) ? e.heading! : 0;
      const shape =
        (e.shape === "ship" || e.shape === "plane") &&
        !Number.isFinite(e.heading)
          ? "dot"
          : e.shape;
      const html = `<span class="adsb-plane ${e.id === p.selected ? "selected" : ""}" style="color:${e.color};transform:rotate(${heading}deg)"><svg viewBox="0 0 24 24">${own(shapes, shape)}</svg></span>`;
      if (!entry.marker.getLatLng().equals([e.lat, e.lon])) {
        entry.marker.setLatLng([e.lat, e.lon]);
      }
      if (entry.html !== html) {
        entry.html = html;
        entry.marker.setIcon(
          L.divIcon({
            html,
            className: "adsb-marker",
            iconSize: [28, 28],
            iconAnchor: [14, 14]
          })
        );
      }
      if (entry.label !== e.label) {
        entry.label = e.label;
        const label = document.createElement("span");
        label.textContent = e.label;
        entry.marker.unbindTooltip().bindTooltip(label, {direction: "top"});
      }
      const points = e.trail.map((t) => t.lat + "," + t.lon).join("|");
      if (entry.points !== points) {
        entry.points = points;
        const segments: L.LatLngExpression[][] = [];
        for (const t of e.trail) {
          if (
            !segments.length ||
            Math.abs(t.lon - (segments.at(-1)!.at(-1) as [number, number])[1]) >
              180
          ) {
            segments.push([]);
          }
          segments.at(-1)!.push([t.lat, t.lon]);
        }
        entry.trail.setLatLngs(segments);
      }
      if (entry.color !== e.color) {
        entry.color = e.color;
        entry.trail.setStyle({color: e.color});
      }
      if (
        p.follow &&
        p.selected === e.id &&
        distanceBearing({lat: m.getCenter().lat, lon: m.getCenter().lng}, e)
          .distance > 0.05
      ) {
        m.panTo([e.lat, e.lon], {animate: false});
      }
    }
    for (const [id, entry] of entries.current) {
      if (!active.has(id)) {
        entry.marker.remove();
        entry.trail.remove();
        entries.current.delete(id);
      }
    }
  }, [p.entities, p.selected, p.follow]);
  useEffect(() => {
    if (!map.current || !p.fit) {
      return;
    }
    const positions = p.entities
      .filter((e) => Math.abs(e.lat) <= 85)
      .map((e) => [e.lat, e.lon] as [number, number]);
    if (p.receiver) {
      positions.push([p.receiver.lat, p.receiver.lon]);
    }
    if (positions.length) {
      map.current.fitBounds(L.latLngBounds(positions), {
        padding: [30, 30],
        maxZoom: 12
      });
    }
  }, [p.fit]);

  return (
    <div className="adsb-map" ref={root} role="region" aria-label={p.label} />
  );
};

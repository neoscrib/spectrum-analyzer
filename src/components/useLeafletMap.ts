import {useEffect, useRef} from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface LeafletMapState {
  root: React.RefObject<HTMLDivElement | null>;
  map: React.RefObject<L.Map | null>;
}

// Keep the same view and layers across incoming telemetry. The caller owns
// tracking, marker updates and deliberate changes of center after mount.
export const useLeafletMap = (
  center: L.LatLngTuple,
  zoom: number,
  tiles: boolean
): LeafletMapState => {
  const root = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  useEffect(() => {
    const m = L.map(root.current!, {
      center,
      zoom,
      worldCopyJump: true,
      preferCanvas: true
    });
    map.current = m;
    L.control.scale({imperial: true}).addTo(m);
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(root.current!);
    return () => {
      resize.disconnect();
      m.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    if (!map.current || !tiles) {
      return;
    }
    const layer = L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        keepBuffer: 0,
        updateWhenIdle: true
      }
    ).addTo(map.current);
    return () => {
      layer.remove();
    };
  }, [tiles]);
  return {root, map};
};

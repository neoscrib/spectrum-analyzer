import { useEffect, useRef } from "react";
import L from "leaflet";
import { LocateFixed } from "lucide-react";
import { useLeafletMap } from "./useLeafletMap";

export default function GpsPositionMap({
  latitude,
  longitude,
  label,
}: {
  latitude: number;
  longitude: number;
  label: string;
}) {
  const { root, map } = useLeafletMap([latitude, longitude], 16, true);
  const marker = useRef<L.Marker | null>(null);
  const follow = useRef(true);
  useEffect(() => {
    const m = map.current!;
    marker.current = L.marker(m.getCenter(), {
      icon: L.divIcon({ className: "gps-map-pin", iconSize: [18, 18] }),
      interactive: false,
      keyboard: false,
    }).addTo(m);
    const stopFollowing = () => {
      follow.current = false;
    };
    m.on("dragstart", stopFollowing);
    return () => {
      m.off("dragstart", stopFollowing);
      marker.current = null;
    };
  }, []);
  useEffect(() => {
    const m = map.current!;
    const position = L.latLng(latitude, longitude);
    marker.current!.setLatLng(position);
    // Keep a stationary receiver's normal fix jitter from moving the tiles.
    if (
      follow.current &&
      m.latLngToContainerPoint(position).distanceTo(m.getSize().divideBy(2)) >
        24
    )
      m.panTo(position, { animate: false });
  }, [latitude, longitude]);
  return (
    <div className="gps-map">
      <div ref={root} className="adsb-map" role="region" aria-label={label} />
      <button
        type="button"
        className="button"
        onClick={() => {
          follow.current = true;
          map.current?.panTo([latitude, longitude], { animate: false });
        }}
      >
        <LocateFixed size={15} aria-hidden="true" /> Recenter
      </button>
    </div>
  );
}

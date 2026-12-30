import {useEffect, useRef} from "react";
import L from "leaflet";
import {LocateFixed} from "lucide-react";
import {useLeafletMap} from "./useLeafletMap";

// Live fixes arrive about every 500 ms. Finish just before the next one.
const transitionMs = 450;
const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const positionLayer = (map: L.Map) => {
  // Keep the dot and disc on one anchor. Leaflet rounds marker positions
  // and circle radii to whole pixels, which hides small changes between fixes.
  const anchor = document.createElement("div");
  const disc = document.createElement("div");
  disc.className = "gps-map-uncertainty";
  const pin = document.createElement("div");
  pin.className = "gps-map-pin";
  anchor.append(disc, pin);
  const marker = L.marker(map.getCenter(), {
    icon: L.divIcon({
      className: "gps-map-icon",
      html: anchor,
      iconSize: [0, 0]
    }),
    interactive: false,
    keyboard: false
  }).addTo(map);

  return (point: L.LatLng, radiusM: number) => {
    marker.setLatLng(point);
    const pixel = map.project(point);
    const offset = pixel.subtract(pixel.round());
    anchor.style.transform = `translate3d(${offset.x}px,${offset.y}px,0)`;
    // Measure the ground distance of one pixel here, at the current zoom.
    const metersPerPixel = map.distance(
      point,
      map.unproject(pixel.add([1, 0]))
    );
    const diameter = (2 * radiusM) / metersPerPixel;
    disc.style.width = disc.style.height = `${diameter}px`;
  };
};

interface IGpsPositionMapProps {
  latitude: number;
  longitude: number;
  horizontalSigmaM: number;
  label: string;
}

export const GpsPositionMap: React.FC<IGpsPositionMapProps> = ({
  latitude,
  longitude,
  horizontalSigmaM,
  label
}) => {
  const {root, map} = useLeafletMap([latitude, longitude], 18, true);
  const draw = useRef<ReturnType<typeof positionLayer> | null>(null);
  const follow = useRef(true);
  const radius =
    Number.isFinite(horizontalSigmaM) && horizontalSigmaM > 0
      ? horizontalSigmaM
      : 0;
  const displayed = useRef({point: L.latLng(latitude, longitude), radius});

  useEffect(() => {
    const m = map.current!;
    draw.current = positionLayer(m);
    const redraw = () =>
      draw.current!(displayed.current.point, displayed.current.radius);
    const stopFollowing = () => {
      follow.current = false;
    };
    m.on("zoom", redraw);
    m.on("dragstart", stopFollowing);
    return () => {
      m.off("zoom", redraw);
      m.off("dragstart", stopFollowing);
      draw.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current!;
    const from = displayed.current;
    // Take the nearest world copy across the international date line.
    const target = L.latLng(
      latitude,
      longitude + 360 * Math.round((from.point.lng - longitude) / 360)
    );
    const animate = !reducedMotion() && !document.hidden;
    if (
      follow.current &&
      m.latLngToContainerPoint(target).distanceTo(m.getSize().divideBy(2)) > 24
    ) {
      m.panTo(target, {
        animate,
        duration: transitionMs / 1000,
        easeLinearity: 0.5
      });
    }

    // Start from the last painted position if a new fix arrives mid-transition.
    const start = performance.now();
    let frame: number;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / transitionMs));
      // Match Leaflet's quadratic pan so the marker doesn't drift backwards
      // when following a moving receiver.
      const ease = 1 - (1 - t) ** 2;
      const point = L.latLng(
        from.point.lat + (target.lat - from.point.lat) * ease,
        from.point.lng + (target.lng - from.point.lng) * ease
      );
      const size = radius > 0 ? from.radius + (radius - from.radius) * ease : 0;
      displayed.current = {point, radius: size};
      draw.current!(point, size);
      if (t < 1) {
        frame = requestAnimationFrame(step);
      }
    };
    if (animate && (!from.point.equals(target) || radius !== from.radius)) {
      frame = requestAnimationFrame(step);
      return () => cancelAnimationFrame(frame);
    }
    displayed.current = {point: target, radius};
    draw.current!(target, radius);
  }, [latitude, longitude, radius]);

  return (
    <div className="gps-map">
      <div ref={root} className="adsb-map" role="region" aria-label={label} />
      <button
        type="button"
        className="button"
        onClick={() => {
          follow.current = true;
          map.current?.panTo(displayed.current.point, {
            animate: !reducedMotion()
          });
        }}
      >
        <LocateFixed size={15} aria-hidden="true" /> Recenter
      </button>
    </div>
  );
};

export default GpsPositionMap;

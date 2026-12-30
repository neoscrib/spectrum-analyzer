import {lazy, Suspense, useEffect, useState} from "react";
import {Check, Copy, ChevronRight} from "lucide-react";
import type {GpsBatch} from "../gps/model";

const GpsPositionMap = lazy(() => import("./GpsPositionMap"));

interface IGpsPositionActionsProps {
  batch: GpsBatch | null;
  active: boolean;
}

export const GpsPositionActions: React.FC<IGpsPositionActionsProps> = ({
  batch,
  active
}) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");
  const fix = batch?.fix;
  const valid =
    fix && Math.abs(fix.latitude) <= 90 && Math.abs(fix.longitude) <= 180;
  const canPlot = valid && Math.abs(fix.latitude) <= 85.05112878;
  const uncertainty =
    fix && Number.isFinite(fix.horizontalSigmaM) && fix.horizontalSigmaM > 0
      ? `Shaded radius ${fix.horizontalSigmaM.toFixed(1)} m (horizontal 1σ)`
      : "Horizontal uncertainty unavailable";
  let source;
  if (batch?.source === "replay") {
    source = "Replay";
  } else if (batch?.source === "test") {
    source = "Test";
  } else if (active) {
    source = "Live SDR";
  } else {
    source = "Last SDR";
  }
  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    if (!valid) {
      setManual("");
      setCopied(false);
    }
  }, [valid]);

  const copy = async () => {
    if (!valid) {
      return;
    }
    const text = `${fix.latitude.toFixed(6)}, ${fix.longitude.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(text);
      setManual("");
      setCopied(true);
    } catch {
      setCopied(false);
      setManual(text);
    }
  };
  const mapHint = () => {
    if (valid && !canPlot) {
      return "Outside the OpenStreetMap latitude range.";
    }
    if (open && canPlot) {
      return `${source} position · ${uncertainty} · Drag to pause following`;
    }
    return "Opening the map requests tiles for this area from OpenStreetMap.";
  };

  return (
    <div className="gps-position-actions">
      <div className="gps-position-buttons">
        <button
          type="button"
          className="inline-disclosure"
          disabled={!canPlot}
          aria-expanded={!!canPlot && open}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight className="disclosure-chevron" size={16} aria-hidden />
          {open && canPlot ? "Hide map" : "Show map"}
        </button>
        <button
          type="button"
          className="button"
          onClick={() => void copy()}
          disabled={!valid}
          aria-live="polite"
        >
          {copied ? (
            <Check size={15} aria-hidden="true" />
          ) : (
            <Copy size={15} aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy coordinates"}
        </button>
        <span className="caption">{mapHint()}</span>
      </div>
      {valid && manual && (
        <label className="caption">
          Clipboard unavailable. Select and copy this pair manually.
          <input
            aria-label="Coordinates to copy"
            readOnly
            value={manual}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
      )}
      {open && canPlot && (
        <Suspense fallback={<p className="caption">Loading map…</p>}>
          <GpsPositionMap
            latitude={fix.latitude}
            longitude={fix.longitude}
            horizontalSigmaM={fix.horizontalSigmaM}
            label={`${source} GPS position map`}
          />
        </Suspense>
      )}
    </div>
  );
};

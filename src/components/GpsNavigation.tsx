import {Summary} from "./Summary";
import {useState} from "react";
import type {GpsBatch} from "../gps/model";

interface IGpsNavigationProps {
  batch: GpsBatch | null;
  l2: boolean;
}

export const GpsNavigation: React.FC<IGpsNavigationProps> = ({batch, l2}) => {
  const [frameKey, setFrameKey] = useState("");
  const frames = [...(batch?.subframes ?? [])].reverse();
  const frame =
    frames.find((f) => `${f.prn}:${f.startSample}` === frameKey) ?? frames[0];
  const renderNavigation = () => {
    if (frame) {
      return (
        <>
          <label>
            {l2 ? "Inspect CNAV message" : "Inspect subframe"}
            <select
              aria-label="GPS navigation subframe"
              value={`${frame.prn}:${frame.startSample}`}
              onChange={(e) => setFrameKey(e.target.value)}
            >
              {frames.map((f) => (
                <option
                  key={`${f.prn}:${f.startSample}`}
                  value={`${f.prn}:${f.startSample}`}
                >
                  G{f.prn} · {l2 ? "MT" : "SF"} {f.id} · TOW {f.tow} · sample{" "}
                  {f.startSample.toFixed(3)}
                </option>
              ))}
            </select>
          </label>
          <p className="caption">
            {l2 ? "CRC-24Q passed." : "All 10 word parities passed."} Carrier
            polarity {frame.polarity > 0 ? "normal" : "inverted"}.{" "}
            {frame.alert ? "Broadcast alert flag set." : ""}
          </p>
          {l2 && <p className="caption">Decoded CNAV bits · 300</p>}
          <pre>{frame.bits}</pre>
          {frame.cnav ? (
            <>
              <p className="caption">Received CM symbols · 600</p>
              <pre>{frame.cnav.symbols}</pre>
            </>
          ) : (
            <>
              <p className="caption">
                Uncomplemented data words (24 bits each)
              </p>
              <pre>
                {frame.data
                  .map((word) =>
                    word.toString(16).toUpperCase().padStart(6, "0")
                  )
                  .join(" ")}
              </pre>
            </>
          )}
        </>
      );
    }
    if (l2) {
      return (
        <p className="caption">
          Waiting for a complete 12-second CNAV message. A standalone fix needs
          matching orbit and clock messages on at least four healthy satellites.
        </p>
      );
    }
    return (
      <p className="caption">
        No validated navigation subframe yet. A full subframe takes six seconds;
        a cold-start ephemeris set commonly needs 30 seconds or more.
      </p>
    );
  };

  return (
    <details className="gps-diagnostics">
      <Summary>
        Navigation messages · {frames.length} retained{" "}
        {l2 ? "CRC-valid CNAV messages" : "parity-valid subframes"}
      </Summary>
      {renderNavigation()}
    </details>
  );
};

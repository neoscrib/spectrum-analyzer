import {Summary} from "./Summary";
import {useState} from "react";
import type {GpsBatch, GpsPeak, GpsChannel} from "../gps/model";
import {GpsCorrelation} from "./GpsCorrelation";

interface IGpsCorrelationEvidenceProps {
  results: GpsPeak[];
  channels: GpsChannel[];
  l2: boolean;
  batch: GpsBatch | null;
}

export const GpsCorrelationEvidence: React.FC<IGpsCorrelationEvidenceProps> = ({
  results,
  channels,
  l2,
  batch
}) => {
  const [inspectPrn, setInspectPrn] = useState<number>();
  const inspected =
    results.find((p) => p.prn === inspectPrn) ??
    results.find((p) => channels.some((c) => c.prn === p.prn)) ??
    results.find((p) => p.accepted) ??
    results[0];

  return (
    <details className="gps-diagnostics">
      <Summary>Acquisition correlation evidence</Summary>
      {results.length ? (
        <>
          <label>
            Inspect PRN
            <select
              aria-label="GPS correlation PRN"
              value={inspected?.prn}
              onChange={(e) => setInspectPrn(Number(e.target.value))}
            >
              {results.map((p) => (
                <option key={p.prn} value={p.prn}>
                  G{p.prn} · {p.accepted ? "detected" : "rejected"}
                </option>
              ))}
            </select>
          </label>
          {inspected && (
            <GpsCorrelation
              peak={inspected}
              period={l2 ? 20460 : 1023}
              rate={batch!.sampleRate}
            />
          )}
        </>
      ) : (
        <p className="caption">
          The first completed PRN search will appear here.
        </p>
      )}
    </details>
  );
};

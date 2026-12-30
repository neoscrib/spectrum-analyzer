import {Summary} from "./Summary";
import {useState} from "react";
import type {GpsDiagnostics} from "../gps/diagnostics";

interface IGpsLossDiagnosticsProps {
  diagnostics: GpsDiagnostics;
}

export const GpsLossDiagnostics: React.FC<IGpsLossDiagnosticsProps> = ({
  diagnostics
}) => {
  const status = diagnostics.status;
  const [interval, setIntervalMs] = useState(diagnostics.intervalMs);
  const download = (rolling: boolean) => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(diagnostics.report(rolling))], {
        type: "application/json"
      })
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = rolling ? "gps-rolling.json" : "gps-lock-loss.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  const captureLabel = () => {
    if (status.phase === "collecting") {
      return `Capturing ${status.remainingSeconds.toFixed(1)} s more`;
    }
    if (status.phase === "partial") {
      return "Stopped before the end of capture";
    }
    return "Capture ready";
  };

  return (
    <details className="gps-loss">
      <Summary>
        Tracking loss diagnostics ·{" "}
        {status.count
          ? `${status.count} captured · ${status.phase}`
          : "Waiting for a group loss"}
      </Summary>
      <p className="caption">
        Two or more previously confirmed PRNs losing lock within the selected
        window trigger a capture. Each capture includes 10 seconds before the
        first failed lock check and 5 seconds after loss when available. A
        receiver restart clears the capture.
      </p>
      <div className="gps-controls">
        <label>
          Loss window
          <select
            value={interval}
            onChange={(e) => {
              const ms = Number(e.target.value);
              diagnostics.intervalMs = ms;
              setIntervalMs(ms);
            }}
          >
            {[50, 100, 250, 500, 1000, 2000].map((ms) => (
              <option key={ms} value={ms}>
                {ms} ms
              </option>
            ))}
          </select>
        </label>
        <button
          className="button"
          disabled={!status.count}
          onClick={() => download(false)}
        >
          Export latest loss JSON
        </button>
        <button
          className="button"
          disabled={!status.available}
          onClick={() => download(true)}
        >
          Export rolling log
        </button>
      </div>
      {status.count > 0 && (
        <p className="caption" role="status">
          Latest group at {status.triggerSeconds?.toFixed(3)} s ·{" "}
          {status.prns.map((p) => "G" + p).join(", ")} · {captureLabel()}.
          {status.clockExcessMs !== undefined && (
            <>
              {" "}
              GPS time advanced {Math.abs(status.clockExcessMs).toFixed(
                2
              )} ms {status.clockExcessMs >= 0 ? "more" : "less"} than the
              sample clock across reacquisition.
            </>
          )}
        </p>
      )}
      <p className="caption">
        Stream resets count sample index mismatches. A device or USB gap can
        leave those indices continuous. Keep receiving after a loss to compare
        decoded GPS time after reacquisition. Exports include timing and signal
        measurements, without raw IQ or position fixes.
      </p>
    </details>
  );
};

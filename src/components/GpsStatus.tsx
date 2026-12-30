import type {GpsBatch, GpsChannel} from "../gps/model";
import type {Settings} from "../model";

interface IGpsStatusProps {
  batch: GpsBatch | null;
  active: boolean;
  l2: boolean;
  channels: GpsChannel[];
  settings: Settings;
}

export const GpsStatus: React.FC<IGpsStatusProps> = ({
  batch,
  active,
  l2,
  channels,
  settings
}) => {
  const seconds = batch ? batch.sample / batch.sampleRate : 0;
  const receiverState = () => {
    if (active) {
      if (batch?.source === "replay") {
        return "Replaying IQ";
      }
      return "Processing IQ";
    }
    return "Stopped · last processed data";
  };
  const renderAcquisition = () => {
    if (!batch) {
      return null;
    }
    if (batch.acquisition.prn) {
      return (
        <>
          PRN {batch.acquisition.prn} ·{" "}
          {batch.acquisition.verifying
            ? "Checking an independent fresh dwell"
            : `carrier bin ${Math.min(batch.acquisition.bin, batch.acquisition.bins)} / ${batch.acquisition.bins}`}
        </>
      );
    }
    if (batch.acquisition.capacityReached) {
      return "Tracking channel capacity reached";
    }
    return "Waiting for samples or all selected PRNs are being tracked";
  };
  const acquisitionMode = () => {
    if (batch?.runtime?.acquisitionMode === "worker") {
      return " · Dedicated acquisition worker";
    }
    if (batch?.runtime?.acquisitionMode === "fallback") {
      return " · Single-worker fallback";
    }
    return " · Fixed replay schedule";
  };

  return (
    <>
      <div className="gps-progress" role="status" data-testid="gps-progress">
        {batch ? (
          <>
            {receiverState()} · {seconds.toFixed(3)} s ·{" "}
            {batch.sampleRate / 1e6} MSPS
            <br />
            {renderAcquisition()} · {batch.acquisition.searched} searches
            completed
            <progress
              value={Math.min(batch.acquisition.bin, batch.acquisition.bins)}
              max={batch.acquisition.bins}
            />
          </>
        ) : (
          "Start reception or replay to search the selected GPS PRNs."
        )}
      </div>
      {batch?.runtime && (
        <p className="caption" data-testid="gps-runtime">
          {batch.runtime.engine === "simd"
            ? "SIMD-accelerated FFT"
            : "Portable scalar FFT"}
          {acquisitionMode()}
          {batch.runtime.restoredEphemerides !== undefined &&
            ` · ${batch.runtime.restoredEphemerides} ${l2 ? "L2C" : "L1"} orbit${batch.runtime.restoredEphemerides === 1 ? "" : "s"} restored`}
          {batch.acquisition.priorityPrns?.length ? (
            <>
              {" "}
              · Startup search priority · PRNs{" "}
              {batch.acquisition.priorityPrns.join(", ")}
            </>
          ) : null}
          {batch.runtime.acquisitionLimited && " · Search paced"}
          {batch.runtime.acquisitionError &&
            ` · ${batch.runtime.acquisitionError}`}
        </p>
      )}
      <div className="nfm-readings">
        <div>
          <span>Tracking confirmed</span>
          <strong>
            {channels.filter((c) => c.state === "tracking").length} /{" "}
            {settings.gps.maxChannels}
          </strong>
        </div>
        <div>
          <span>
            {l2 ? "CRC-valid CNAV messages" : "Parity-valid subframes"}
          </span>
          <strong>{channels.reduce((n, c) => n + c.validSubframes, 0)}</strong>
        </div>
        <div>
          <span>Lock losses / stream resets</span>
          <strong>
            {batch?.losses ?? 0} / {batch?.gaps ?? 0}
          </strong>
        </div>
        <div>
          <span>Acquisition / combined DSP time</span>
          <strong>
            {batch
              ? `${batch.acquisitionMs.toFixed(0)} / ${batch.processingMs.toFixed(0)} ms`
              : "—"}
          </strong>
        </div>
      </div>
    </>
  );
};

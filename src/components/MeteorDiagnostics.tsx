import type {MeteorStatus} from "../meteor/model";
import {MeteorConstellation} from "./MeteorConstellation";

interface IMeteorDiagnosticsProps {
  constellation: Float32Array<ArrayBufferLike> | null;
  status: MeteorStatus | null;
}

export const MeteorDiagnostics: React.FC<IMeteorDiagnosticsProps> = ({
  constellation,
  status
}) => {
  return (
    <div className="meteor-diagnostics">
      <MeteorConstellation data={constellation} />
      <div className="meteor-stat-grid" data-testid="meteor-stats">
        <div>
          <span>Frames · valid / rejected</span>
          <strong data-testid="meteor-frames">
            {status?.frames ?? 0} / {status?.badFrames ?? 0}
          </strong>
        </div>
        <div>
          <span>Packets / image strips</span>
          <strong data-testid="meteor-strips">
            {status?.packets ?? 0} / {status?.strips ?? 0}
          </strong>
        </div>
        <div>
          <span>Residual carrier / Doppler</span>
          <strong>
            {status
              ? `${status.carrier.toFixed(1)} / ${status.dopplerHz.toFixed(1)} Hz`
              : "—"}
          </strong>
        </div>
        <div>
          <span>RS corrections / JPEG rejects</span>
          <strong>
            {status?.corrected ?? 0} / {status?.jpegErrors ?? 0}
          </strong>
        </div>
        <div>
          <span>Viterbi metric / last RS result</span>
          <strong>
            {status?.viterbi ?? "—"} / {status?.rs ?? "—"}
          </strong>
        </div>
        <div>
          <span>Reacquisitions / buffered soft bits</span>
          <strong>
            {status?.reacquisitions ?? 0} / {status?.bufferedSoftBits ?? 0}
          </strong>
        </div>
        <div>
          <span>Input / elapsed sample time</span>
          <strong>
            {status
              ? `${(status.sampleRate / 1e6).toFixed(4)} MSPS · ${(status.samples / status.sampleRate).toFixed(1)} s`
              : "2.4 MSPS live"}
          </strong>
        </div>
        <div>
          <span>Digital tuning offset</span>
          <strong>{status ? `${status.offsetHz.toFixed(1)} Hz` : "—"}</strong>
        </div>
        {status?.captureTimeUtc && (
          <div>
            <span>Recorded sample UTC</span>
            <strong>{status.captureTimeUtc}</strong>
          </div>
        )}
        <div>
          <span>Last block DSP / WASM memory</span>
          <strong>
            {status
              ? `${status.decodeMs.toFixed(1)} ms · ${(status.memoryBytes / 1048576).toFixed(0)} MiB`
              : "—"}
          </strong>
        </div>
      </div>
    </div>
  );
};

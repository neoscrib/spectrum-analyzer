import {Download} from "lucide-react";
import {
  metadataName,
  type RecordingKind,
  recordingFormat,
  type RecordingState
} from "../recording/model";
import {downloadBlob} from "../recording/storage";
import type {IqFormat} from "../meteor/model";
import {byteRate as bytesPerSecond} from "../recording/destination";
import {size} from "./recording-size";

interface IRecordingStatusProps {
  preparing: boolean;
  state: RecordingState;
  active: boolean;
  savedKind: RecordingKind;
  savedRate: number;
  sampleRate: number;
  format: IqFormat;
  result: boolean;
  onClear: () => void;
}

export const RecordingStatus: React.FC<IRecordingStatusProps> = ({
  preparing,
  state,
  active,
  savedKind,
  savedRate,
  sampleRate,
  format,
  result,
  onClear
}) => {
  const captureLabel = () => {
    if (preparing) {
      return "Preparing recording";
    }
    if (state.phase === "recording") {
      return "Recording";
    }
    if (state.phase === "saving") {
      return "Finishing file…";
    }
    if (state.phase === "complete") {
      if (state.mode === "disk") {
        return "Saved to chosen folder";
      }
      if (state.mode === "library") {
        return "Saved to library";
      }
      return "Ready to download";
    }
    if (state.phase === "error") {
      return "Save needs attention";
    }
    if (active) {
      return "Ready";
    }
    return "Start a source to record";
  };

  return (
    <>
      <div className="iq-progress" role="status" aria-live="polite">
        <strong data-testid="iq-recording-status">{captureLabel()}</strong>
        {state.info && (
          <>
            <span>
              {state.info.source === "test" || state.info.receiver?.generated
                ? "GENERATED TEST"
                : "Live RF"}{" "}
              {savedKind.toUpperCase()} ·{" "}
              {(
                (state.info.audio
                  ? state.info.settings.channel
                  : state.info.settings.center) / 1e6
              ).toFixed(4)}{" "}
              MHz
            </span>
            <span data-testid="iq-recording-size">
              {(state.bytes / savedRate).toFixed(3)} s ·{" "}
              {state.info.opus
                ? "~" +
                  size(
                    (state.bytes / savedRate) *
                      bytesPerSecond("opus", sampleRate, format)
                  )
                : size(state.bytes)}
              {state.phase === "recording" || state.phase === "saving"
                ? ` · ${size(state.queued)} pending`
                : ""}
            </span>
            <span className="iq-filename">{state.info.filename}</span>
          </>
        )}
      </div>
      {result && (
        <>
          <p
            className={`caption iq-result ${state.phase === "error" ? "iq-error" : ""}`}
            role={state.phase === "error" ? "alert" : undefined}
          >
            {state.reason}
          </p>
          <div className="iq-downloads">
            {state.blob && (
              <button
                className="button"
                onClick={() => downloadBlob(state.info!.filename, state.blob!)}
              >
                <Download size={14} /> Download{" "}
                {state.info?.audio
                  ? "audio (." + savedKind + ")"
                  : "IQ (." + recordingFormat(state.info!) + ")"}
              </button>
            )}
            {state.metadata && (
              <button
                className="button"
                onClick={() =>
                  downloadBlob(
                    metadataName(state.info!.filename),
                    new Blob([state.metadata!], {type: "application/json"})
                  )
                }
              >
                <Download size={14} /> Download SigMF metadata
              </button>
            )}
            <button className="button" onClick={onClear}>
              {state.mode === "download"
                ? "Discard capture"
                : "Clear recording status"}
            </button>
          </div>
          {state.blob && (
            <p className="caption">
              Download {state.info?.audio ? "the file" : "both files"} before
              starting another capture or closing this tab.
            </p>
          )}
        </>
      )}
    </>
  );
};

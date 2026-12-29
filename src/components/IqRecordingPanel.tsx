import { CollapsibleSection } from "./CollapsibleSection";
import { Circle, Download, Square, LibraryBig } from "lucide-react";
import { canStoreFiles } from "../library/storage";
import { useState } from "react";
import {
  MEMORY_LIMIT,
  metadataName,
  recordingRate,
  recordingFormat,
  type RecordingState,
  type RecordingSink,
} from "../recording/model";
import { canStreamToFolder, downloadBlob } from "../recording/storage";
import type { ReceiverInfo } from "../sources/model";
import type { IqFormat } from "../meteor/model";
import { iqStride } from "../meteor/input";
const size = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
export function IqRecordingPanel({
  state,
  active,
  busy,
  preparing,
  onStart,
  onStop,
  onClear,
  onLibrary,
  receiver,
  sampleRate = 2400000,
  format = "cu8",
}: {
  sampleRate?: number;
  format?: IqFormat;
  receiver?: ReceiverInfo;
  state: RecordingState;
  active: boolean;
  busy: boolean;
  preparing: boolean;
  onStart: (mode: RecordingSink["mode"], seconds: number) => Promise<void>;
  onLibrary: () => void;
  onStop: () => Promise<void>;
  onClear: () => void;
}) {
  const folderAvailable = canStreamToFolder();
  const [mode, setMode] = useState<RecordingSink["mode"]>(
    folderAvailable ? "disk" : canStoreFiles() ? "library" : "download",
  );
  const [seconds, setSeconds] = useState(10);
  const locked =
    preparing || state.phase === "recording" || state.phase === "saving";
  const result = state.phase === "complete" || state.phase === "error";
  const rate = locked && state.info ? recordingRate(state.info) : sampleRate;
  const currentFormat =
    locked && state.info ? recordingFormat(state.info) : format;
  const byteRate = rate * iqStride(currentFormat);
  const savedRate = state.info
    ? recordingRate(state.info) * iqStride(recordingFormat(state.info))
    : byteRate;
  return (
    <CollapsibleSection
      className="panel iq-panel"
      aria-label="IQ recording"
      title="IQ recording"
      header={
        <div className="panel-title">
          <h2>
            <Circle
              size={16}
              className={state.phase === "recording" ? "iq-rec-dot" : ""}
            />{" "}
            IQ recording
          </h2>
          <span className="chip">{currentFormat.toUpperCase()}</span>
        </div>
      }
    >
      <p className="caption">
        {currentFormat.toUpperCase()} at {rate / 1e6} MSPS · {size(byteRate)}/s
        ({size(byteRate * 60)}
        /min).
        {receiver?.transport === "WebSocket" &&
          ` Records bridge output after any resampling${currentFormat === "cu8" ? " and 8-bit conversion" : currentFormat === "cs16" ? " and 16-bit conversion" : ", retaining float32 precision"}; native source details are retained in SigMF metadata.`}
      </p>
      <label className="field-label" htmlFor="iq-storage">
        Save destination
      </label>
      <select
        id="iq-storage"
        value={mode}
        disabled={locked}
        onChange={(e) => setMode(e.target.value as typeof mode)}
      >
        <option value="library" disabled={!canStoreFiles()}>
          Library · on this device
        </option>
        <option value="disk" disabled={!folderAvailable}>
          Folder · stream to disk
        </option>
        <option value="download">Download · up to 64 MiB</option>
      </select>
      <label className="field-label" htmlFor="iq-duration">
        Recording duration
      </label>
      <select
        id="iq-duration"
        value={seconds}
        disabled={locked}
        onChange={(e) => setSeconds(Number(e.target.value))}
      >
        {[2, 5, 10, 30, 60, 300, 900].map((duration) => (
          <option key={duration} value={duration}>
            {duration < 60
              ? `${duration} seconds`
              : `${duration / 60} minute${duration > 60 ? "s" : ""}`}{" "}
            · {size(duration * byteRate)}
          </option>
        ))}
        <option value="0">Until stopped</option>
      </select>
      <p className="caption iq-storage-note">
        {mode === "disk"
          ? "Choose a folder once for this capture. IQ and SigMF metadata are saved together when recording finishes."
          : mode === "library"
            ? "Stream IQ and save SigMF locally for offline replay. Clearing site data deletes these recordings."
            : `Kept in memory until downloaded. Stops at ${size(MEMORY_LIMIT)} (about ${(MEMORY_LIMIT / byteRate).toFixed(1)} seconds), even if a longer duration is selected.`}
      </p>
      {state.phase === "recording" ? (
        <button className="button stop-button" onClick={() => void onStop()}>
          <Square size={14} fill="currentColor" />
          Stop IQ recording
        </button>
      ) : (
        <button
          className="button"
          disabled={!active || busy || locked}
          onClick={() => void onStart(mode, seconds)}
        >
          <Circle size={14} />
          {preparing
            ? mode === "disk"
              ? "Choosing folder…"
              : "Preparing…"
            : state.phase === "saving"
              ? "Saving IQ…"
              : result
                ? "New IQ recording"
                : "Record IQ"}
        </button>
      )}
      <div className="iq-progress" role="status" aria-live="polite">
        <strong data-testid="iq-recording-status">
          {preparing
            ? "Choosing save destination"
            : state.phase === "recording"
              ? "Recording"
              : state.phase === "saving"
                ? "Finishing file…"
                : state.phase === "complete"
                  ? state.mode === "disk"
                    ? "Saved to chosen folder"
                    : state.mode === "library"
                      ? "Saved to library"
                      : "Ready to download"
                  : state.phase === "error"
                    ? "Save needs attention"
                    : active
                      ? "Ready"
                      : "Start a source to record"}
        </strong>
        {state.info && (
          <>
            <span>
              {state.info.source === "test" || state.info.receiver?.generated
                ? "GENERATED TEST IQ"
                : "Live RF IQ"}{" "}
              · {(state.info.settings.center / 1e6).toFixed(4)} MHz
            </span>
            <span data-testid="iq-recording-size">
              {(state.bytes / savedRate).toFixed(3)} s · {size(state.bytes)}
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
                <Download size={14} /> Download IQ (.
                {recordingFormat(state.info!)})
              </button>
            )}
            {state.metadata && (
              <button
                className="button"
                onClick={() =>
                  downloadBlob(
                    metadataName(state.info!.filename),
                    new Blob([state.metadata!], { type: "application/json" }),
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
              Download both files before starting another capture or closing
              this tab.
            </p>
          )}
        </>
      )}
      <button className="button iq-open-library" onClick={onLibrary}>
        <LibraryBig size={15} /> Open library
      </button>
      <p className="caption iq-scope">
        Records raw I/Q before decoder filtering. Display zoom, view freeze, and
        audio playback do not affect it. Scanning pauses on the current RF
        window while recording. Applying receiver or decoder settings finishes
        this file. Stop recording and wait for saving before closing this tab.
      </p>
    </CollapsibleSection>
  );
}

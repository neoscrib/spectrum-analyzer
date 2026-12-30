import {CollapsibleSection} from "./CollapsibleSection";
import {Circle, Download, Square, LibraryBig} from "lucide-react";
import {canStoreFiles} from "../library/storage";
import {useState, useEffect} from "react";
import {
  MEMORY_LIMIT,
  metadataName,
  recordingRate,
  recordingStride,
  type RecordingKind,
  type RecordingRequest,
  recordingFormat,
  type RecordingState,
  type RecordingSink
} from "../recording/model";
import {canStreamToFolder, downloadBlob} from "../recording/storage";
import type {ReceiverInfo} from "../sources/model";
import type {IqFormat} from "../meteor/model";
import {FormatField, NoteField} from "../recording/Options";
import {hasAudio, type Schedule, type Target} from "../recording/schedules";
import {Schedules} from "../recording/Schedules";
import {opusAvailable} from "../recording/opus";
import {byteRate as bytesPerSecond} from "../recording/destination";
const size = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
export function RecordingPanel({
  state,
  target,
  onScheduled,
  active,
  busy,
  preparing,
  onStart,
  onStop,
  onClear,
  onLibrary,
  receiver,
  sampleRate = 2400000,
  format = "cu8"
}: {
  target: Target;
  onScheduled: (s: Schedule) => Promise<string>;
  sampleRate?: number;
  format?: IqFormat;
  receiver?: ReceiverInfo;
  state: RecordingState;
  active: boolean;
  busy: boolean;
  preparing: boolean;
  onStart: (request: RecordingRequest) => Promise<void>;
  onLibrary: () => void;
  onStop: () => Promise<void>;
  onClear: () => void;
}) {
  const folderAvailable = canStreamToFolder();
  const defaultDestination = () => {
    if (canStoreFiles()) {
      return "library";
    }
    if (folderAvailable) {
      return "disk";
    }
    return "download";
  };
  const [mode, setMode] = useState<RecordingSink["mode"]>(defaultDestination);
  const [preference, choose] = useState<RecordingKind>("wav");
  const [folder, setFolder] = useState<string | undefined>("Recordings");
  const [opus, setOpus] = useState(false);
  useEffect(() => {
    void opusAvailable().then(setOpus);
  }, []);
  const [seconds, setSeconds] = useState(10);
  const locked =
    preparing || state.phase === "recording" || state.phase === "saving";
  const result = state.phase === "complete" || state.phase === "error";
  const audio = hasAudio(target);
  let savedKind: RecordingKind;
  if (state.info?.audio) {
    if (state.info.opus) {
      savedKind = "opus";
    } else {
      savedKind = "wav";
    }
  } else {
    savedKind = "iq";
  }
  let kind: RecordingKind;
  if (locked && state.info) {
    kind = savedKind;
  } else if (audio) {
    kind = preference;
  } else {
    kind = "iq";
  }
  const currentFormat = kind === "iq" ? format : kind;
  const byteRate = bytesPerSecond(kind, sampleRate, format);
  const savedRate = state.info
    ? recordingRate(state.info) * recordingStride(state.info)
    : byteRate;
  const label = kind === "iq" ? "IQ" : "audio";
  const destinationHint = () => {
    if (mode === "disk") {
      return "Choose a folder once for this recording.";
    }
    if (mode === "library") {
      return "Saved locally in browser storage. Clearing site data deletes these recordings.";
    }
    return `Kept in memory until downloaded. Stops at ${size(MEMORY_LIMIT)} (about ${(MEMORY_LIMIT / byteRate).toFixed(1)} seconds), even if a longer duration is selected.`;
  };
  const actionLabel = () => {
    if (preparing) {
      if (mode === "disk") {
        return "Choosing folder…";
      }
      return "Preparing…";
    }
    if (state.phase === "saving") {
      return "Saving…";
    }
    if (result) {
      return "New " + label + " recording";
    }
    return "Record " + label;
  };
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
    <CollapsibleSection
      className="panel iq-panel"
      aria-label="Recording"
      title="Recording"
      header={
        <div className="panel-title">
          <h2>
            <Circle
              size={16}
              className={state.phase === "recording" ? "iq-rec-dot" : ""}
            />{" "}
            Recording
          </h2>
          <span className="chip">{currentFormat.toUpperCase()}</span>
        </div>
      }
    >
      <FormatField
        value={kind}
        change={choose}
        audio={audio}
        opus={opus}
        disabled={locked}
      />
      <p className="caption iq-storage-note">
        {kind === "iq" ? (
          <>
            Raw {format.toUpperCase()} at {sampleRate / 1e6} MSPS ·{" "}
            {size(byteRate)}/s ({size(byteRate * 60)}/min).
            {receiver?.transport === "WebSocket" &&
              " Records bridge output. Native source details are retained in SigMF."}
            {!audio && " Select an audio decoder to record sound."}
          </>
        ) : (
          <>
            48 kHz stereo · {kind === "wav" ? "16-bit PCM" : "96 kbps Opus"} · ~
            {size(byteRate * 60)}/min. Records even with playback off.
          </>
        )}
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
        {[2, 5, 10, 30, 60, 300, 900, 1800, 3600].map((duration) => (
          <option key={duration} value={duration}>
            {duration < 60
              ? `${duration} seconds`
              : `${duration / 60} minute${duration > 60 ? "s" : ""}`}{" "}
            · {size(duration * byteRate)}
          </option>
        ))}
        <option value="0">Until stopped</option>
      </select>
      {mode === "library" && (
        <NoteField folder={folder} change={setFolder} disabled={locked} />
      )}
      <p className="caption iq-storage-note">{destinationHint()}</p>
      {state.phase === "recording" ? (
        <button className="button stop-button" onClick={() => void onStop()}>
          <Square size={14} fill="currentColor" />
          Stop {savedKind === "iq" ? "IQ" : "audio"} recording
        </button>
      ) : (
        <button
          className="button"
          disabled={!active || busy || locked}
          onClick={() => void onStart({mode, seconds, kind, folder})}
        >
          <Circle size={14} />
          {actionLabel()}
        </button>
      )}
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
      <Schedules
        target={target}
        kind={kind}
        active={active}
        busy={busy || preparing}
        opus={opus}
        folder={folder}
        format={format}
        seconds={seconds}
        onRun={onScheduled}
      />
      <button className="button iq-open-library" onClick={onLibrary}>
        <LibraryBig size={15} /> Open library
      </button>
      <p className="caption iq-scope">
        {kind === "iq"
          ? "Records the full RF window before filtering."
          : "Records decoder output before volume and playback mixing."}{" "}
        Scanning pauses during recording. Retuning finishes the file. Wait for
        saving before closing this tab.
      </p>
    </CollapsibleSection>
  );
}

import {CollapsibleSection} from "./CollapsibleSection";
import {Circle, Square, LibraryBig} from "lucide-react";
import {canStoreFiles} from "../library/storage";
import {useState, useEffect} from "react";
import {
  recordingRate,
  recordingStride,
  type RecordingKind,
  type RecordingRequest,
  type RecordingState,
  type RecordingSink
} from "../recording/model";
import {canStreamToFolder} from "../recording/storage";
import type {ReceiverInfo} from "../sources/model";
import type {IqFormat} from "../meteor/model";
import {FormatField} from "../recording/FormatField";
import {hasAudio, type Schedule, type Target} from "../recording/schedules";
import {Schedules} from "../recording/Schedules";
import {opusAvailable} from "../recording/opus";
import {byteRate as bytesPerSecond} from "../recording/destination";
import {size} from "./recording-size";
import {RecordingStatus} from "./RecordingStatus";
import {RecordingDestination} from "./RecordingDestination";

interface IRecordingPanelProps {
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
}

export const RecordingPanel: React.FC<IRecordingPanelProps> = ({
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
}) => {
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
      <RecordingDestination
        mode={mode}
        byteRate={byteRate}
        locked={locked}
        setMode={setMode}
        folderAvailable={folderAvailable}
        seconds={seconds}
        setSeconds={setSeconds}
        folder={folder}
        setFolder={setFolder}
      />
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
      <RecordingStatus
        preparing={preparing}
        state={state}
        active={active}
        savedKind={savedKind}
        savedRate={savedRate}
        sampleRate={sampleRate}
        format={format}
        result={result}
        onClear={onClear}
      />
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
};

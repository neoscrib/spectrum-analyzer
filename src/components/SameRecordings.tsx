import {Summary} from "./Summary";
import {useState, type RefObject} from "react";
import type {Settings} from "../model";
import type {SameBatch, SameRecord} from "../same/model";
import type {IqReplayRequest} from "../recording/replay";
import type {ReplayState} from "../radio";
import {IqReplayControls} from "./IqReplayControls";

interface ISameRecordingsProps {
  setError: React.Dispatch<React.SetStateAction<string>>;
  setExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  fileWorker: RefObject<Worker | null>;
  imported: RefObject<SameBatch[]>;
  settings: Settings;
  supported: boolean;
  records: SameRecord[];
  active: boolean;
  busy: boolean;
  replay: ReplayState | null;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
}

export const SameRecordings: React.FC<ISameRecordingsProps> = ({
  setError,
  setExpanded,
  fileWorker,
  imported,
  settings,
  supported,
  records,
  active,
  busy,
  replay,
  onReplay,
  onStop
}) => {
  const [fileBusy, setFileBusy] = useState(false);
  const [fileState, setFileState] = useState("");
  const [reference, setReference] = useState(() =>
    new Date().toISOString().slice(0, 16)
  );
  const analyze = (file?: File) => {
    if (fileBusy) {
      return;
    }
    const date = new Date(reference + "Z");
    if (!Number.isFinite(date.getTime())) {
      setError("Choose a valid UTC capture reference date.");
      return;
    }
    setError("");
    setFileBusy(true);
    setExpanded(true);
    setFileState(
      file ? `Analyzing ${file.name}…` : "Analyzing GENERATED test audio…"
    );
    const worker = new Worker(
      new URL("../same/file.worker.ts", import.meta.url),
      {type: "module"}
    );
    fileWorker.current = worker;
    worker.onmessage = ({
      data
    }: MessageEvent<
      | {type: "batch"; batch: SameBatch}
      | {type: "error"; message: string}
      | {type: "complete"; samples: number; rate: number}
      | {type: "progress"; fraction: number}
    >) => {
      if (data.type === "batch") {
        imported.current.push(data.batch);
      }
      if (data.type === "error") {
        setError(data.message);
        setFileBusy(false);
        worker.terminate();
        fileWorker.current = null;
      }
      if (data.type === "complete") {
        setFileState(
          `Decoded ${(data.samples / data.rate).toFixed(1)} s of ${file ? "recorded" : "GENERATED test"} audio · ${(data.rate / 1000).toFixed(2)} kHz`
        );
        setFileBusy(false);
        worker.terminate();
        fileWorker.current = null;
      }
    };
    worker.onerror = (e) => {
      setError(e.message);
      setFileBusy(false);
      worker.terminate();
      fileWorker.current = null;
    };
    worker.postMessage({
      file,
      generated: !file,
      attention: settings.same.attention,
      reference: date.toISOString()
    });
  };
  if (!supported && !records.length) {
    return null;
  }

  return (
    <details>
      <Summary>Recorded audio, IQ replay &amp; generated test</Summary>
      <p className="caption">
        NOAA example near Mora, Minnesota: 162.425 MHz · NFM · 25 kHz width · ±5
        kHz deviation. Kanabec County: 027065. SAME is sent only during alerts
        and tests, not continuously.
      </p>
      <label className="same-reference">
        Capture reference · UTC (year inference)
        <input
          type="datetime-local"
          aria-label="SAME capture reference UTC"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
      </label>
      <div className="same-controls">
        <label className="button secondary">
          Decode WAV audio
          <input
            className="same-file"
            type="file"
            aria-label="SAME audio WAV"
            accept=".wav,audio/wav"
            disabled={fileBusy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                analyze(f);
              }
              e.target.value = "";
            }}
          />
        </label>
        <button
          className="button secondary"
          disabled={fileBusy}
          onClick={() => analyze()}
        >
          Decode generated SAME test audio
        </button>
        {fileBusy && (
          <button
            className="button secondary"
            onClick={() => {
              fileWorker.current?.terminate();
              fileWorker.current = null;
              setFileBusy(false);
              setFileState("Audio analysis stopped.");
            }}
          >
            Stop audio analysis
          </button>
        )}
      </div>
      <p className="caption">
        WAV analysis reads bounded chunks at the original 8–96 kHz rate and
        leaves radio playback running. Generated audio is a labeled weekly-test
        fixture, not a received broadcast.
      </p>
      <IqReplayControls
        label="SAME"
        className="same-filters"
        settings={{...settings, same: {...settings.same, enabled: true}}}
        active={active}
        busy={busy || !supported}
        replay={replay}
        onReplay={onReplay}
        onStop={onStop}
        referenceTime={() => new Date(reference + "Z").toISOString()}
        startLabel={`Replay IQ through ${settings.decoder.toUpperCase()} + SAME`}
      />
      <p className="caption">
        Set the decoder frequency to the recorded station before replay. SigMF
        sets the capture center and reference date; raw IQ without metadata uses
        the current center/reference. Replay runs at 1× with normal audio
        controls.
      </p>
      {fileState && <p role="status">{fileState}</p>}
    </details>
  );
};

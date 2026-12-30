import {Summary} from "./Summary";
import type {TranscriptionState} from "../transcription/types";
import {useState} from "react";
import type {TranscriptionController} from "../transcription/controller";
import {speechModels} from "../transcription/models";
import {mb} from "./speech-format";

interface ITranscriptionBenchmarkProps {
  state: TranscriptionState;
  controller: TranscriptionController;
  setError: React.Dispatch<React.SetStateAction<string>>;
}

export const TranscriptionBenchmark: React.FC<ITranscriptionBenchmarkProps> = ({
  state,
  controller,
  setError
}) => {
  const [benchmarkSeconds, setBenchmarkSeconds] = useState(30);

  return (
    <details>
      <Summary>Performance & local WAV benchmark</Summary>
      <div className="transcription-metrics">
        <span>
          Initialization{" "}
          <strong>
            {state.runtime
              ? (state.runtime.initializationMs / 1000).toFixed(2) + " s"
              : "—"}
          </strong>
        </span>
        <span>
          Allocated WASM heap{" "}
          <strong>{state.runtime ? mb(state.runtime.memoryBytes) : "—"}</strong>
        </span>
        <span>
          Model download{" "}
          <strong>
            {mb(
              speechModels.find((m) => m.id === controller.getConfig().model)!
                .bytes
            )}
          </strong>
        </span>
        <span>
          Last inference / audio{" "}
          <strong>
            {(state.lastInferenceMs / 1000).toFixed(2)} /{" "}
            {(state.lastAudioMs / 1000).toFixed(2)} s
          </strong>
        </span>
        <span>
          Real-time factor{" "}
          <strong>{state.lastAudioMs ? state.lastRtf.toFixed(2) : "—"}</strong>
        </span>
        <span>
          Last queue wait{" "}
          <strong>{(state.lastQueueMs / 1000).toFixed(2)} s</strong>
        </span>
        <span>
          Waiting segments <strong>{state.queueDepth} / 8</strong>
        </span>
        <span>
          Processed / dropped / failed{" "}
          <strong>
            {state.processed} / {state.dropped} / {state.failed}
          </strong>
        </span>
        <span>
          PCM preparation drops <strong>{state.inputDrops}</strong>
        </span>
      </div>
      <p className="caption">
        RTF = inference time / audio time; below 1 is faster than real time.
        Short clips still incur encoder overhead. Queue: 8 waiting chunks or 120
        seconds; newest overflow is dropped. Counters are per session; processed
        counts logical transmissions, dropped and failed count chunks.
      </p>
      <div className="transcription-actions">
        <label>
          Benchmark clip
          <select
            aria-label="Speech benchmark duration"
            value={benchmarkSeconds}
            onChange={(e) => setBenchmarkSeconds(Number(e.target.value))}
          >
            {[1, 3, 5, 10, 15, 30].map((s) => (
              <option key={s} value={s}>
                First {s} second{s === 1 ? "" : "s"}
              </option>
            ))}
          </select>
        </label>
        <label className="file-button">
          Transcribe local WAV
          <input
            type="file"
            accept=".wav"
            aria-label="Benchmark speech WAV"
            disabled={state.phase !== "ready"}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) {
                try {
                  controller.benchmark(file, benchmarkSeconds);
                } catch (e) {
                  setError(String(e));
                }
              }
            }}
          />
        </label>
      </div>
      <p className="caption">
        8–96 kHz PCM/float WAV; clips shorter than the selected duration keep
        their actual duration. Benchmarks use the same inference queue and
        appear below as PCM file input.
      </p>
    </details>
  );
};

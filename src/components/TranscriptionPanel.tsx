import {own} from "../own";
import {useEffect, useRef, useState, useSyncExternalStore} from "react";
import {AudioLines} from "lucide-react";
import {CollapsibleSection} from "./CollapsibleSection";
import type {TranscriptionController} from "../transcription/controller";
import type {
  TranscriptionConfig,
  TransmissionTranscript
} from "../transcription/types";
import {speechModels} from "../transcription/models";

const mb = (bytes: number) => (bytes / 1048576).toFixed(1) + " MiB";
const textExport = (rows: TransmissionTranscript[]) =>
  rows
    .map(
      (r) =>
        `${new Date(r.startedAt).toISOString()} · ${r.receiver.label} · ${r.receiver.frequencyHz ? (r.receiver.frequencyHz / 1e6).toFixed(6) + " MHz" : "PCM"} · ${r.receiver.modulation} · ${r.receiver.source}\n${r.text || `[${r.status}]`}`
    )
    .join("\n\n");
function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], {type}));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function TranscriptionPanel({
  controller
}: {
  controller: TranscriptionController;
}) {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot
  );
  const [draft, setDraft] = useState<TranscriptionConfig>(() =>
    controller.getConfig()
  );
  const [cached, setCached] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [modelProgress, setModelProgress] = useState<number | null>(null);
  const [downloadId, setDownloadId] = useState("");
  const [search, setSearch] = useState("");
  const [receiver, setReceiver] = useState("");
  const [frequency, setFrequency] = useState("");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const [follow, setFollow] = useState(true);
  const [benchmarkSeconds, setBenchmarkSeconds] = useState(30);
  const scroll = useRef<HTMLDivElement>(null);
  const lastScrollGesture = useRef(-Infinity);
  const downloadAbort = useRef<AbortController | null>(null);
  const refresh = async () =>
    setCached((await controller.models.list()).map((m) => m.id));
  useEffect(() => {
    void refresh().catch((e) => setError(String(e)));
    return () => downloadAbort.current?.abort();
  }, [controller]);
  useEffect(() => {
    if (follow && scroll.current) {
      scroll.current.scrollTop = scroll.current.scrollHeight;
    }
  }, [state.rows, follow]);
  const run = async (fn: () => Promise<unknown>) => {
    setError("");
    setBusy(true);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const update = <K extends keyof TranscriptionConfig>(
    key: K,
    value: TranscriptionConfig[K]
  ) => setDraft((d) => ({...d, [key]: value}));
  const apply = () => run(() => controller.configure(draft));
  const modelDownload = (id: string) =>
    run(async () => {
      downloadAbort.current = new AbortController();
      setDownloadId(id);
      setModelProgress(0);
      try {
        await controller.models.ensure(
          id,
          setModelProgress,
          downloadAbort.current.signal
        );
      } finally {
        setModelProgress(null);
        downloadAbort.current = null;
      }
    });
  const rows = state.rows.filter(
    (r) =>
      (!search ||
        `${r.text} ${r.receiver.label} ${r.receiver.modulation}`
          .toLowerCase()
          .includes(search.toLowerCase())) &&
      (!receiver || r.receiver.id === receiver) &&
      (!frequency ||
        Math.abs(r.receiver.frequencyHz - Number(frequency) * 1e6) < 500) &&
      (!since || r.startedAt >= new Date(since).getTime()) &&
      (!until || r.startedAt <= new Date(until).getTime())
  );
  const receivers = [
    ...new Map(
      [...state.rows.map((r) => r.receiver), ...state.receivers].map((r) => [
        r.id,
        r
      ])
    ).values()
  ];
  const transcriptionStatus = () => {
    if (state.enabled) {
      if (state.phase === "loading") {
        return `Loading ${Math.round(state.progress * 100)}%`;
      }
      if (state.runtime) {
        return `${state.runtime.engine} · ${state.runtime.threads} threads`;
      }
      return "Model unavailable";
    }
    return "Disabled · no inference resources allocated";
  };
  return (
    <CollapsibleSection
      className="panel transcription-panel"
      title="Local transcription"
      aria-label="Local transcription"
      mobileOnly={false}
      defaultOpen={false}
      header={
        <div className="transcription-heading">
          <AudioLines size={18} />
          <h2>Local transcription</h2>
          <span className="chip" data-testid="speech-phase">
            {state.phase}
            {state.enabled && state.queueDepth > 0
              ? ` · ${state.queueDepth} queued`
              : ""}
          </span>
        </div>
      }
    >
      <p className="caption">
        Whisper runs on this device. Audio and transcripts stay here. Models
        download only when requested; cached models work offline. Playback mute
        does not mute transcription.
      </p>
      <div className="transcription-actions">
        <label className="check">
          <input
            type="checkbox"
            aria-label="Enable local transcription"
            checked={state.enabled}
            disabled={busy && state.phase !== "loading"}
            onChange={(e) =>
              void run(async () => {
                if (e.target.checked) {
                  await controller.configure(draft);
                  await controller.enable();
                } else {
                  await controller.disable();
                }
              })
            }
          />
          Enable transcription
        </label>
        <span>{transcriptionStatus()}</span>
        {state.phase === "loading" && (
          <progress
            aria-label="Speech model loading"
            value={state.progress}
            max="1"
          />
        )}
      </div>
      {(error || state.error) && (
        <p role="alert" className="error-text">
          {error || state.error}
        </p>
      )}
      {state.runtime?.fallback && (
        <p className="caption">
          Single-thread fallback: {state.runtime.fallback}
        </p>
      )}
      <details className="transcription-settings">
        <summary>Models & transcription settings</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void apply();
          }}
        >
          <div className="transcription-fields">
            <label>
              Whisper model
              <select
                aria-label="Speech model"
                value={draft.model}
                onChange={(e) => update("model", e.target.value)}
              >
                {speechModels
                  .filter((m) => m.id !== "silero-v6.2.0")
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} · {mb(m.bytes)}
                      {cached.includes(m.id) ? " · cached" : ""}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Inference threads
              <input
                aria-label="Inference threads"
                type="number"
                min="1"
                max="8"
                value={draft.threads}
                onChange={(e) => update("threads", Number(e.target.value))}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                aria-label="Use Silero VAD"
                checked={draft.vad}
                onChange={(e) => update("vad", e.target.checked)}
              />
              Silero voice activity detection
            </label>
            <label>
              VAD threshold
              <input
                type="number"
                min="0.05"
                max="0.95"
                step="0.05"
                value={draft.vadThreshold}
                onChange={(e) => update("vadThreshold", Number(e.target.value))}
              />
            </label>
          </div>
          <p className="caption">
            Base.en is the default. Quantized models use less memory. Silero
            uses a separate{" "}
            {mb(speechModels.find((m) => m.id === "silero-v6.2.0")!.bytes)}{" "}
            model; lower thresholds preserve weaker speech. RF squelch takes
            priority over the energy gate.
          </p>
          <div className="transcription-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => void modelDownload(draft.model)}
            >
              Download selected model
            </button>
            <button
              type="button"
              disabled={busy || !draft.vad}
              onClick={() => void modelDownload("silero-v6.2.0")}
            >
              Download VAD model
            </button>
            <label className="file-button">
              Import model file
              <input
                type="file"
                aria-label="Import speech model"
                accept=".bin"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) {
                    void run(async () => {
                      const expected = speechModels.find(
                        (m) => m.id === draft.model
                      )!;
                      if (file.size !== expected.bytes) {
                        throw Error(
                          "Model file size does not match the selected model."
                        );
                      }
                      await controller.models.import(
                        draft.model,
                        await file.arrayBuffer()
                      );
                    });
                  }
                }}
              />
            </label>
          </div>
          {modelProgress !== null && (
            <div className="transcription-actions">
              <progress
                aria-label="Model download progress"
                value={modelProgress}
                max="1"
              />
              <span>
                {downloadId} · {Math.round(modelProgress * 100)}%
              </span>
              <button
                type="button"
                onClick={() => downloadAbort.current?.abort()}
              >
                Cancel download
              </button>
            </div>
          )}
          {cached.length > 0 && (
            <ul className="transcription-models">
              {cached.map((id) => (
                <li key={id}>
                  {id}
                  <button
                    type="button"
                    disabled={
                      busy ||
                      (state.enabled &&
                        (id === controller.getConfig().model ||
                          (id === "silero-v6.2.0" &&
                            controller.getConfig().vad)))
                    }
                    onClick={() => void run(() => controller.models.remove(id))}
                  >
                    Delete cached {id}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label>
            Initial prompt
            <textarea
              aria-label="Transcription initial prompt"
              maxLength={2000}
              rows={2}
              value={draft.prompt}
              onChange={(e) => update("prompt", e.target.value)}
              placeholder="Place names, call signs, domain vocabulary…"
            />
          </label>
          <details>
            <summary>Transmission boundaries</summary>
            <div className="transcription-fields">
              {(
                [
                  ["preRollMs", "Pre-roll (ms)", 0, 2000],
                  ["postRollMs", "Post-roll (ms)", 0, 3000],
                  ["hangMs", "Squelch hang (ms)", 0, 2000],
                  ["minMs", "Minimum speech / gate-open (ms)", 100, 2000],
                  ["maxMs", "Maximum chunk (ms)", 3000, 30000],
                  ["overlapMs", "Long-chunk overlap (ms)", 0, 2000],
                  [
                    "energyDbfs",
                    "Energy gate without RF squelch (dBFS)",
                    -90,
                    -5
                  ]
                ] as const
              ).map(([key, label, min, max]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    value={own(draft, key)}
                    min={min}
                    max={max}
                    onChange={(e) => update(key, Number(e.target.value))}
                  />
                </label>
              ))}
            </div>
          </details>
          <details>
            <summary>Receiver preferences ({receivers.length})</summary>
            <p className="caption">
              All available voice receivers are included by default. NFM bank
              channels remain separate; P25 Trunking follows the decoder’s
              selected clear calls and voice limit.
            </p>
            {receivers.map((r) => (
              <div className="transcription-receiver" key={r.id}>
                <label className="check">
                  <input
                    type="checkbox"
                    aria-label={`Transcribe ${r.label}`}
                    checked={draft.receivers[r.id]?.enabled !== false}
                    onChange={(e) =>
                      update("receivers", {
                        ...draft.receivers,
                        [r.id]: {
                          ...draft.receivers[r.id],
                          enabled: e.target.checked
                        }
                      })
                    }
                  />
                  {r.label} · {r.id}
                </label>
                <input
                  aria-label={`Prompt for ${r.label}`}
                  maxLength={2000}
                  placeholder="Use global prompt"
                  value={draft.receivers[r.id]?.prompt ?? ""}
                  onChange={(e) =>
                    update("receivers", {
                      ...draft.receivers,
                      [r.id]: {
                        ...draft.receivers[r.id],
                        prompt: e.target.value || undefined
                      }
                    })
                  }
                />
              </div>
            ))}
          </details>
          <div className="transcription-fields">
            <label className="check">
              <input
                type="checkbox"
                checked={draft.persist}
                onChange={(e) => update("persist", e.target.checked)}
              />
              Save transcript history on this device
            </label>
            <label>
              Retention (hours)
              <input
                type="number"
                min="1"
                max="720"
                value={draft.retentionHours}
                onChange={(e) =>
                  update("retentionHours", Number(e.target.value))
                }
              />
            </label>
            <label>
              Transcript storage (MiB)
              <input
                type="number"
                min="1"
                max="100"
                value={draft.storageMb}
                onChange={(e) => update("storageMb", Number(e.target.value))}
              />
            </label>
          </div>
          <p className="caption">
            Text and metadata only. Retention starts when saved, including
            replay. Disabling persistence keeps existing saved history until
            expiry or deletion. Clear history removes it from this device.
          </p>
          <button type="submit" disabled={busy}>
            Apply transcription settings
          </button>
        </form>
      </details>
      <details>
        <summary>Performance & local WAV benchmark</summary>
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
            <strong>
              {state.runtime ? mb(state.runtime.memoryBytes) : "—"}
            </strong>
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
            <strong>
              {state.lastAudioMs ? state.lastRtf.toFixed(2) : "—"}
            </strong>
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
          Short clips still incur encoder overhead. Queue: 8 waiting chunks or
          120 seconds; newest overflow is dropped. Counters are per session;
          processed counts logical transmissions, dropped and failed count
          chunks.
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
      <div className="transcription-fields transcription-filters">
        <label>
          Search transcripts
          <input
            type="search"
            aria-label="Search transcripts"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label>
          Receiver
          <select
            aria-label="Filter transcript receiver"
            value={receiver}
            onChange={(e) => setReceiver(e.target.value)}
          >
            <option value="">All receivers</option>
            {receivers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Frequency (MHz ±0.0005)
          <input
            type="number"
            step="any"
            aria-label="Filter transcript frequency"
            value={frequency}
            onChange={(e) => setFrequency(e.target.value)}
          />
        </label>
        <label>
          From
          <input
            type="datetime-local"
            aria-label="Transcripts from"
            value={since}
            onChange={(e) => setSince(e.target.value)}
          />
        </label>
        <label>
          Until
          <input
            type="datetime-local"
            aria-label="Transcripts until"
            value={until}
            onChange={(e) => setUntil(e.target.value)}
          />
        </label>
      </div>
      <div className="transcription-actions">
        <label className="check">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => {
              lastScrollGesture.current = -Infinity;
              setFollow(e.target.checked);
            }}
          />
          Follow latest
        </label>
        <button
          onClick={() =>
            void navigator.clipboard
              .writeText(textExport(rows))
              .catch((e) => setError(String(e)))
          }
        >
          Copy transcripts
        </button>
        <button
          onClick={() =>
            download(
              "spectrum-transcripts.json",
              JSON.stringify({version: 1, transcripts: rows}, null, 2),
              "application/json"
            )
          }
        >
          Export transcripts JSON
        </button>
        <button
          onClick={() =>
            download("spectrum-transcripts.txt", textExport(rows), "text/plain")
          }
        >
          Export transcripts text
        </button>
        <button onClick={() => void run(() => controller.clearHistory())}>
          Clear transcript history
        </button>
      </div>
      <div
        className="transcription-history"
        ref={scroll}
        onWheel={() => {
          lastScrollGesture.current = performance.now();
        }}
        onTouchStart={() => {
          lastScrollGesture.current = performance.now();
        }}
        onTouchMove={() => {
          lastScrollGesture.current = performance.now();
        }}
        onPointerDown={() => {
          lastScrollGesture.current = performance.now();
        }}
        onKeyDown={() => {
          lastScrollGesture.current = performance.now();
        }}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (
            performance.now() - lastScrollGesture.current < 2000 &&
            el.scrollHeight - el.scrollTop - el.clientHeight > 45
          ) {
            setFollow(false);
          }
        }}
        aria-label="Transcript history"
        tabIndex={0}
      >
        {!rows.length && (
          <p className="caption">
            No matching transmissions. Enable transcription, then receive AM,
            FM, or clear P25 Trunking voice.
          </p>
        )}
        {rows.map((r) => (
          <article
            key={r.id}
            className="transcript-row"
            data-testid="transcript-row"
          >
            <header>
              <time dateTime={new Date(r.startedAt).toISOString()}>
                {new Date(r.startedAt).toLocaleString()}
              </time>
              <strong>{r.receiver.label}</strong>
              <span>
                {r.receiver.frequencyHz
                  ? (r.receiver.frequencyHz / 1e6).toFixed(6) + " MHz"
                  : "PCM"}{" "}
                · {r.receiver.modulation} · {r.receiver.source}
              </span>
              <span className={`chip transcript-${r.status}`}>{r.status}</span>
            </header>
            <p>
              {r.text ||
                (r.status === "filtered"
                  ? "No speech / too brief"
                  : r.error || "Waiting for speech…")}
            </p>
            <footer>
              {(r.durationMs / 1000).toFixed(2)} s · inference{" "}
              {(r.inferenceDurationMs / 1000).toFixed(2)} s · wait{" "}
              {(r.queueDurationMs / 1000).toFixed(2)} s
              {r.receiver.signalLevelDbfs !== undefined
                ? ` · ${r.receiver.signalLevelDbfs.toFixed(1)} dBFS`
                : ""}
              {r.receiver.sourceRadioId
                ? ` · Radio ${r.receiver.sourceRadioId}`
                : ""}
              {r.receiver.slot ? ` · slot ${r.receiver.slot}` : ""}
              {r.receiver.recordingFilename
                ? ` · IQ ${r.receiver.recordingFilename}`
                : ""}
              {r.truncated ? " · text limit reached" : ""}
            </footer>
            {r.error && r.text && <p className="error-text">{r.error}</p>}
            {(r.averageLogProbability !== undefined ||
              r.vadMaxProbability !== undefined) && (
              <details>
                <summary>Model metrics</summary>
                <p className="caption">
                  Average token log probability:{" "}
                  {r.averageLogProbability?.toFixed(3) ?? "—"} · no-speech
                  probability: {r.noSpeechProbability?.toFixed(3) ?? "—"} · max
                  VAD probability {r.vadMaxProbability?.toFixed(3) ?? "—"}.
                  Model outputs; not calibrated confidence or RF measurements.
                </p>
              </details>
            )}
          </article>
        ))}
      </div>
      <p className="caption">
        Last 200 transmissions in memory. Transcription may be inaccurate,
        especially with noise or weak signals; verify important information
        against the audio.
      </p>
    </CollapsibleSection>
  );
}

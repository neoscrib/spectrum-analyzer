import {useEffect, useRef, useState, useSyncExternalStore} from "react";
import {Speech} from "lucide-react";
import {CollapsibleSection} from "./CollapsibleSection";
import type {TranscriptionController} from "../transcription/controller";
import type {TranscriptionConfig} from "../transcription/types";
import {TranscriptionSettings} from "./TranscriptionSettings";
import {TranscriptionBenchmark} from "./TranscriptionBenchmark";
import {TranscriptHistory} from "./TranscriptHistory";

interface ITranscriptionPanelProps {
  controller: TranscriptionController;
  supported: boolean;
}

export const TranscriptionPanel: React.FC<ITranscriptionPanelProps> = ({
  controller,
  supported
}) => {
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
  const downloadAbort = useRef<AbortController | null>(null);
  const refresh = async () =>
    setCached((await controller.models.list()).map((m) => m.id));
  useEffect(() => {
    if (supported) {
      void refresh().catch((e) => setError(String(e)));
    }
  }, [controller, supported]);
  useEffect(() => () => downloadAbort.current?.abort(), [controller]);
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
      hidden={!supported && !state.enabled && !busy}
      className="panel transcription-panel"
      title="Local transcription"
      aria-label="Local transcription"
      defaultOpen={false}
      header={
        <div className="transcription-heading">
          <Speech size={18} />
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
      {!supported && (
        <p className="caption">
          This decoder has no speech input. Switch to AM, WFM, NFM, WWV, NXDN48
          or P25 to transcribe radio audio.
        </p>
      )}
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
      <TranscriptionSettings
        apply={apply}
        draft={draft}
        update={update}
        cached={cached}
        busy={busy}
        modelDownload={modelDownload}
        run={run}
        controller={controller}
        modelProgress={modelProgress}
        downloadId={downloadId}
        downloadAbort={downloadAbort}
        state={state}
        receivers={receivers}
      />
      <TranscriptionBenchmark
        state={state}
        controller={controller}
        setError={setError}
      />
      <TranscriptHistory
        state={state}
        receivers={receivers}
        setError={setError}
        run={run}
        controller={controller}
      />
      <p className="caption">
        Last 200 transmissions in memory. Transcription may be inaccurate,
        especially with noise or weak signals; verify important information
        against the audio.
      </p>
    </CollapsibleSection>
  );
};

export default TranscriptionPanel;

import {Summary} from "./Summary";
import {Check, HardDrive, Trash2} from "lucide-react";
import {SpeechReceivers} from "./SpeechReceivers";
import type {TranscriptionController} from "../transcription/controller";
import type {
  TranscriptionConfig,
  TranscriptionState,
  SpeechReceiver
} from "../transcription/types";
import {SpeechModelPicker} from "./SpeechModelPicker";

interface ITranscriptionSettingsProps {
  apply: () => Promise<void>;
  draft: TranscriptionConfig;
  update: <K extends keyof TranscriptionConfig>(
    key: K,
    value: TranscriptionConfig[K]
  ) => void;
  cached: string[];
  busy: boolean;
  modelDownload: (id: string) => Promise<void>;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  controller: TranscriptionController;
  modelProgress: number | null;
  downloadId: string;
  downloadAbort: React.RefObject<AbortController | null>;
  state: TranscriptionState;
  receivers: SpeechReceiver[];
}

export const TranscriptionSettings: React.FC<ITranscriptionSettingsProps> = ({
  apply,
  draft,
  update,
  cached,
  busy,
  modelDownload,
  run,
  controller,
  modelProgress,
  downloadId,
  downloadAbort,
  state,
  receivers
}) => {
  const applied = controller.getConfig();
  const inUse = (id: string) =>
    state.enabled &&
    (id === applied.model || (id === "silero-v6.2.0" && applied.vad));

  return (
    <details className="transcription-settings">
      <Summary>Models &amp; transcription settings</Summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void apply();
        }}
      >
        <SpeechModelPicker
          draft={draft}
          update={update}
          cached={cached}
          busy={busy}
          modelDownload={modelDownload}
          run={run}
          controller={controller}
        />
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
          <div className="speech-cache">
            <h3>
              <HardDrive size={15} aria-hidden /> On this device
            </h3>
            <ul className="transcription-models">
              {cached.map((id) => (
                <li key={id}>
                  {id}
                  <button
                    aria-label={`Delete cached ${id}`}
                    title={inUse(id) ? "Model in use" : `Delete cached ${id}`}
                    type="button"
                    disabled={busy || inUse(id)}
                    onClick={() => void run(() => controller.models.remove(id))}
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <label className="speech-prompt">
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
        <SpeechReceivers draft={draft} update={update} receivers={receivers} />
        <div className="speech-history-options">
          <label className="check">
            <input
              type="checkbox"
              checked={draft.persist}
              onChange={(e) => update("persist", e.target.checked)}
            />
            Save transcript history on this device
          </label>
          {draft.persist && (
            <>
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
            </>
          )}
          <p className="caption">
            Only text and metadata are saved. Turning this off keeps existing
            entries until they expire or you clear history.
          </p>
        </div>
        <button className="button primary" type="submit" disabled={busy}>
          <Check size={16} aria-hidden /> Apply transcription settings
        </button>
      </form>
    </details>
  );
};

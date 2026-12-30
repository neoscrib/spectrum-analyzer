import {own} from "../own";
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
  return (
    <details className="transcription-settings">
      <summary>Models & transcription settings</summary>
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
                        (id === "silero-v6.2.0" && controller.getConfig().vad)))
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
                ["energyDbfs", "Energy gate without RF squelch (dBFS)", -90, -5]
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
              onChange={(e) => update("retentionHours", Number(e.target.value))}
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
          Text and metadata only. Retention starts when saved, including replay.
          Disabling persistence keeps existing saved history until expiry or
          deletion. Clear history removes it from this device.
        </p>
        <button type="submit" disabled={busy}>
          Apply transcription settings
        </button>
      </form>
    </details>
  );
};

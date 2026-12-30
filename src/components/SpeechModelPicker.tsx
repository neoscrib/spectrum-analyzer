import type {TranscriptionController} from "../transcription/controller";
import type {TranscriptionConfig} from "../transcription/types";
import {
  Check,
  ChevronDown,
  Cpu,
  Download,
  Upload,
  AudioLines
} from "lucide-react";
import {speechModel, speechModels} from "../transcription/models";
import {mb} from "./speech-format";

interface ISpeechModelPickerProps {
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
}

export const SpeechModelPicker: React.FC<ISpeechModelPickerProps> = ({
  draft,
  update,
  cached,
  busy,
  modelDownload,
  run,
  controller
}) => {
  const selected = speechModel(draft.model);
  const silero = speechModel("silero-v6.2.0");
  const local = cached.includes(selected.id);
  const vadLocal = cached.includes(silero.id);
  const importFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) {
      return;
    }
    void run(async () => {
      if (file.size !== selected.bytes) {
        throw Error("Model file size does not match the selected model.");
      }
      await controller.models.import(selected.id, await file.arrayBuffer());
    });
  };

  return (
    <div className="speech-model-picker">
      <section aria-label="Speech recognition">
        <h3>
          <Cpu size={16} aria-hidden /> Whisper
          <span className="speech-availability" data-local={local}>
            {local ? "On device" : mb(selected.bytes)}
          </span>
        </h3>
        <div className="speech-model-fields">
          <label>
            Speech model
            <span className="select-wrap full">
              <select
                value={selected.id}
                onChange={(e) => update("model", e.target.value)}
                aria-label="Speech model"
              >
                {speechModels
                  .filter((m) => m.id !== silero.id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} · {mb(m.bytes)}
                      {cached.includes(m.id) ? " · cached" : ""}
                    </option>
                  ))}
              </select>
              <ChevronDown size={14} aria-hidden />
            </span>
          </label>
          <label>
            Inference threads
            <input
              type="number"
              min="1"
              max="8"
              value={draft.threads}
              onChange={(e) => update("threads", Number(e.target.value))}
            />
          </label>
        </div>
        <p className="caption">
          Start with base.en. Choose a q5_1 model to use less memory.
        </p>
        <div className="transcription-actions">
          {local ? (
            <span className="speech-ready">
              <Check size={15} aria-hidden />
              Available offline
            </span>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void modelDownload(selected.id)}
            >
              <Download size={15} aria-hidden /> Download selected model
            </button>
          )}
          <label className="file-button">
            <Upload size={15} aria-hidden /> Import .bin
            <input
              type="file"
              aria-label="Import speech model"
              accept=".bin"
              disabled={busy}
              onChange={importFile}
            />
          </label>
        </div>
      </section>
      <section aria-label="Voice activity detection">
        <h3>
          <AudioLines size={16} aria-hidden /> Voice detection
          <span className="speech-availability" data-local={vadLocal}>
            {vadLocal ? "On device" : mb(silero.bytes)}
          </span>
        </h3>
        <div className="speech-model-fields">
          <label className="check">
            <input
              type="checkbox"
              checked={draft.vad}
              onChange={(e) => update("vad", e.target.checked)}
            />
            Use Silero VAD
          </label>
          <label>
            VAD threshold
            <input
              type="number"
              min="0.05"
              max="0.95"
              step="0.05"
              disabled={!draft.vad}
              value={draft.vadThreshold}
              onChange={(e) => update("vadThreshold", Number(e.target.value))}
            />
          </label>
        </div>
        <p className="caption">
          Lower the threshold to keep weaker speech. Raise it to reject more
          noise.
        </p>
        <div className="transcription-actions">
          {vadLocal ? (
            <span className="speech-ready">
              <Check size={15} aria-hidden />
              Available offline
            </span>
          ) : (
            <button
              type="button"
              disabled={busy || !draft.vad}
              onClick={() => void modelDownload(silero.id)}
            >
              <Download size={15} aria-hidden /> Download VAD model
            </button>
          )}
        </div>
      </section>
    </div>
  );
};

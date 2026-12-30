import type {TranscriptionController} from "../transcription/controller";
import type {TranscriptionConfig} from "../transcription/types";
import {speechModels} from "../transcription/models";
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
  return (
    <>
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
        Base.en is the default. Quantized models use less memory. Silero uses a
        separate {mb(speechModels.find((m) => m.id === "silero-v6.2.0")!.bytes)}{" "}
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
    </>
  );
};

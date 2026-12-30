import {Summary} from "./Summary";
import {own} from "../own";
import type {TranscriptionConfig, SpeechReceiver} from "../transcription/types";

interface ISpeechReceiversProps {
  draft: TranscriptionConfig;
  update: <K extends keyof TranscriptionConfig>(
    key: K,
    value: TranscriptionConfig[K]
  ) => void;
  receivers: SpeechReceiver[];
}

export const SpeechReceivers: React.FC<ISpeechReceiversProps> = ({
  draft,
  update,
  receivers
}) => {
  return (
    <div className="speech-receivers">
      <details>
        <Summary>Transmission boundaries</Summary>
        <p className="caption">
          RF squelch takes priority over the energy gate when available.
        </p>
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
        <Summary>Receiver preferences ({receivers.length})</Summary>
        <p className="caption">
          All available voice receivers are included by default. NFM bank
          channels stay separate. P25 and NXDN48 follow the decoder’s listening
          choices for clear calls. NXDN48 groups receivers by RAN and
          destination.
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
    </div>
  );
};

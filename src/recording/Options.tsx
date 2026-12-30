import {useState, useId} from "react";
import {openNotebook} from "../library/db";
import type {RecordingKind} from "./model";

export function FormatField({
  value,
  change,
  audio,
  opus,
  disabled = false
}: {
  value: RecordingKind;
  change: (kind: RecordingKind) => void;
  audio: boolean;
  opus: boolean;
  disabled?: boolean;
}) {
  return (
    <label className="record-field">
      Recording format
      <select
        aria-label="Recording format"
        disabled={disabled}
        value={value}
        onChange={(e) => change(e.target.value as RecordingKind)}
      >
        <option disabled={!audio} value="wav">
          Audio · WAV / PCM 16-bit
        </option>
        <option disabled={!audio || !opus} value="opus">
          Audio · Ogg Opus 96 kbps{!opus ? " (unavailable)" : ""}
        </option>
        <option value="iq">Raw IQ + SigMF</option>
      </select>
    </label>
  );
}
export function NoteField({
  folder,
  change,
  disabled = false
}: {
  folder?: string;
  change: (v?: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [options, setOptions] = useState<string[]>([]);
  const [previous, setPrevious] = useState("Recordings");
  async function suggest() {
    const db = await openNotebook();
    try {
      setOptions(await db.getAll("folders"));
    } finally {
      db.close();
    }
  }
  return (
    <div className="record-note">
      <label>
        <input
          type="checkbox"
          checked={folder !== undefined}
          disabled={disabled}
          onChange={(e) => {
            if (folder !== undefined) {
              setPrevious(folder);
            }
            change(e.target.checked ? previous : undefined);
          }}
        />{" "}
        Create notebook entry
      </label>
      {folder !== undefined && (
        <label className="record-field">
          Notebook folder
          <input
            value={folder}
            aria-label="Notebook folder"
            list={id}
            disabled={disabled}
            maxLength={512}
            onFocus={() => void suggest().catch(() => {})}
            placeholder="Notebook root"
            onChange={(e) => change(e.target.value)}
          />
          <datalist id={id}>
            {options.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
          <small>Use / for subfolders, e.g. Radio/Weather.</small>
        </label>
      )}
    </div>
  );
}

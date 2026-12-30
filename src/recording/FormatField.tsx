import type {RecordingKind} from "./model";

interface IFormatFieldProps {
  value: RecordingKind;
  change: (kind: RecordingKind) => void;
  audio: boolean;
  opus: boolean;
  disabled?: boolean;
}

export const FormatField: React.FC<IFormatFieldProps> = ({
  value,
  change,
  audio,
  opus,
  disabled = false
}) => {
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
};

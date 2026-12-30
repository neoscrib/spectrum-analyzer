import {useId} from "react";
import {CTCSS, DCS_CODES, type ToneFilter} from "../presets/model";

interface IToneSelectProps {
  value: ToneFilter | null;
  onChange: (value: ToneFilter | null) => void;
  disabled?: boolean;
  label?: string;
}

export const ToneSelect: React.FC<IToneSelectProps> = ({
  value,
  onChange,
  disabled = false,
  label = "Code filter"
}) => {
  const id = useId();
  let key;
  if (value) {
    if (value.type === "ctcss") {
      key = `ctcss:${value.hz}`;
    } else {
      key = `dcs:${value.code}:${value.inverted ? "I" : "N"}`;
    }
  } else {
    key = "any";
  }

  return (
    <label className="preset-field" htmlFor={id}>
      {label}
      <select
        id={id}
        aria-label={label}
        disabled={disabled}
        value={key}
        onChange={(e) => {
          const [type, code, polarity] = e.target.value.split(":");
          const toneValue = (): ToneFilter | null => {
            if (type === "ctcss") {
              return {type, hz: Number(code)};
            }
            if (type === "dcs" && code) {
              return {type, code, inverted: polarity === "I"};
            }
            return null;
          };
          onChange(toneValue());
        }}
      >
        <option value="any">Any code · detect only</option>
        <optgroup label="CTCSS (Hz)">
          {CTCSS.map((hz) => (
            <option key={hz} value={`ctcss:${hz}`}>
              {hz.toFixed(1)} Hz
            </option>
          ))}
        </optgroup>
        <optgroup label="DCS normal">
          {DCS_CODES.map((code) => (
            <option key={code} value={`dcs:${code}:N`}>
              {code}N
            </option>
          ))}
        </optgroup>
        <optgroup label="DCS inverted">
          {DCS_CODES.map((code) => (
            <option key={code} value={`dcs:${code}:I`}>
              {code}I
            </option>
          ))}
        </optgroup>
      </select>
    </label>
  );
};

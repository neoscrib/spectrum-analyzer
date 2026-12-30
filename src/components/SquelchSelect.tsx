import {useId} from "react";

interface ISquelchSelectProps {
  value: number | null;
  onChange: (value: number | null) => void;
  label?: string;
  disabled?: boolean;
}

export const SquelchSelect: React.FC<ISquelchSelectProps> = ({
  value,
  onChange,
  label = "Squelch",
  disabled = false
}) => {
  const id = useId();

  return (
    <label className="preset-field" htmlFor={id}>
      {label}
      <select
        id={id}
        aria-label={label}
        disabled={disabled}
        value={value ?? "off"}
        onChange={(e) =>
          onChange(e.target.value === "off" ? null : Number(e.target.value))
        }
      >
        <option value="off">Off · monitor noise</option>
        {[
          ...new Set([
            -100,
            -95,
            -90,
            -85,
            -80,
            -75,
            -70,
            -65,
            -60,
            -55,
            -50,
            -45,
            -40,
            -35,
            -30,
            -25,
            -20,
            ...(value === null ? [] : [value])
          ])
        ]
          .sort((a, b) => a - b)
          .map((v) => (
            <option key={v} value={v}>
              {v} dBFS
            </option>
          ))}
      </select>
    </label>
  );
};

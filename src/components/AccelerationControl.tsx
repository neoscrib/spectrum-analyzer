import {Summary} from "./Summary";
import {useEffect, useState} from "react";
import {
  observe,
  probe,
  isAcceleration,
  type Acceleration,
  type Decision
} from "../gpu/runtime";

interface IAccelerationControlProps {
  value: Acceleration;
  disabled: boolean;
  speechEnabled: boolean;
  onChange: (mode: Acceleration) => void;
}

export const AccelerationControl: React.FC<IAccelerationControlProps> = ({
  value,
  disabled,
  speechEnabled,
  onChange
}) => {
  const [capability, setCapability] = useState("");
  const [checks, setChecks] = useState<Decision[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (value === "cpu") {
      return;
    }
    setCapability("Checking WebGPU…");
    void probe().then(
      (s) => {
        if (!cancelled) {
          setCapability(s);
        }
      },
      () => {
        if (!cancelled) {
          setCapability("WebGPU unavailable · using CPU");
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [value]);
  useEffect(
    () =>
      observe((d) =>
        setChecks((old) =>
          [d, ...old.filter((x) => x.workload !== d.workload)].slice(0, 12)
        )
      ),
    []
  );
  const lockedReason = () => {
    if (speechEnabled) {
      return " · Stop reception and transcription to change";
    }
    if (disabled) {
      return " · Stop reception to change";
    }
    return "";
  };

  return (
    <div className="acceleration-control">
      <label className="field-label" htmlFor="dsp-acceleration">
        DSP acceleration
      </label>
      <select
        id="dsp-acceleration"
        disabled={disabled}
        value={value}
        onChange={(e) => {
          const mode = e.target.value;
          if (isAcceleration(mode)) {
            setChecks([]);
            onChange(mode);
          }
        }}
      >
        <option value="auto">Automatic</option>
        <option value="cpu">CPU only</option>
        <option value="gpu">Prefer GPU</option>
      </select>
      <p className="caption" role="status">
        {value === "cpu" ? "WebGPU off" : capability}
        {lockedReason()}
      </p>
      {value !== "cpu" && checks.length > 0 && (
        <details>
          <Summary>Recent acceleration checks</Summary>
          {checks.map((d) => (
            <p key={d.workload}>
              <strong>
                {d.workload} · {d.backend}
              </strong>
              <br />
              {d.reason}
              {d.cpuMs !== undefined && d.gpuMs !== undefined && (
                <>
                  <br />
                  CPU {d.cpuMs.toFixed(2)} ms · GPU {d.gpuMs.toFixed(2)} ms
                </>
              )}
            </p>
          ))}
        </details>
      )}
    </div>
  );
};

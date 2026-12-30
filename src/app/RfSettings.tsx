import {SlidersHorizontal} from "lucide-react";
import {CollapsibleSection} from "../components/CollapsibleSection";
import {useAnalyzer} from "./useAnalyzer";

export const RfSettings: React.FC = () => {
  const {
    hardware: {
      sourceOptions,
      receiver,
      rfDraft,
      busy,
      setRfDraft,
      rfPending,
      settings,
      source
    },
    tuning: {apply},
    signals: {appliedMonitor}
  } = useAnalyzer();
  const gainHint = () => {
    if (sourceOptions.kind === "spyserver") {
      return "Gain is a server index. Device gain may be fixed when sharing a receiver.";
    }
    if (sourceOptions.kind === "soapy") {
      return "Gain follows the native driver. Antenna power is not controlled by the bridge.";
    }
    return "Bias tee off. Gain rounds to a supported hardware step.";
  };

  return (
    <CollapsibleSection
      className="panel rf-panel"
      title="RF settings"
      aria-label="RF settings"
      header={
        <div className="panel-title">
          <h2>
            <SlidersHorizontal size={17} /> RF settings
          </h2>
        </div>
      }
    >
      <div className="gain-heading">
        <label htmlFor="gain">
          {receiver.gain.unit === "index" ? "Gain index" : "Tuner gain"}
        </label>
        <strong>
          {rfDraft.auto
            ? "Auto"
            : `${rfDraft.gain.toFixed(receiver.gain.unit ? 0 : 1)} ${receiver.gain.unit ?? "dB"}`}
        </strong>
      </div>
      <input
        id="gain"
        className="gain-slider"
        type="range"
        min={receiver.gain.min}
        max={receiver.gain.max}
        step={receiver.gain.step}
        value={rfDraft.gain}
        disabled={busy || rfDraft.auto}
        onChange={(e) =>
          setRfDraft((s) => ({...s, gain: Number(e.target.value)}))
        }
      />
      <div className="gain-ends">
        <span>
          {receiver.gain.min} {receiver.gain.unit ?? "dB"}
        </span>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={rfDraft.auto}
            disabled={busy || !receiver.gain.auto}
            onChange={(e) =>
              setRfDraft((s) => ({...s, auto: e.target.checked}))
            }
          />{" "}
          Auto gain
        </label>
        <span>
          {receiver.gain.max} {receiver.gain.unit ?? "dB"}
        </span>
      </div>
      <div className="ppm-row">
        <label htmlFor="ppm">Frequency correction</label>
        <div>
          <input
            id="ppm"
            type="number"
            min="-200"
            max="200"
            value={rfDraft.ppm}
            disabled={busy || !receiver.ppm}
            onChange={(e) => setRfDraft((s) => ({...s, ppm: e.target.value}))}
          />
          <span>ppm</span>
        </div>
      </div>
      <button
        className="button rf-apply"
        disabled={busy || !rfPending}
        onClick={() =>
          void apply(
            {
              ...settings,
              gain: rfDraft.auto ? null : rfDraft.gain,
              ppm: Number(rfDraft.ppm)
            },
            appliedMonitor
          )
        }
      >
        Apply RF settings
      </button>
      <p
        className={`caption ${rfPending ? "warning-text" : ""}`}
        data-testid="applied-rf-settings"
      >
        {source === "live" ? "Applied" : "Saved"}:{" "}
        {settings.gain === null
          ? "Auto gain"
          : `${settings.gain.toFixed(receiver.gain.unit ? 0 : 1)} ${receiver.gain.unit ?? "dB"}`}{" "}
        · {settings.ppm} ppm{rfPending ? " · Pending RF changes" : ""}
      </p>
      <p className="caption">{gainHint()}</p>
    </CollapsibleSection>
  );
};

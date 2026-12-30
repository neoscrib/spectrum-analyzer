import {receiverStatus} from "./metrics";
import {Activity, Signal, Gauge, Cpu, Layers3} from "lucide-react";
import {CollapsibleSection} from "../components/CollapsibleSection";
import {useAnalyzer} from "./useAnalyzer";

export const SignalMonitor: React.FC = () => {
  const {
    hardware: {active, source, sourceOptions},
    signals: {metrics}
  } = useAnalyzer();

  return (
    <CollapsibleSection
      title="Signal monitor"
      header={
        <div className="signal-strip-heading">
          <Activity size={18} aria-hidden />
          <h2>Signal monitor</h2>
          <small>{receiverStatus(source)}</small>
        </div>
      }
      className="signal-strip panel"
      aria-label="Signal measurements"
    >
      <div className="measurement">
        <Signal size={18} aria-hidden />
        <span>Input power</span>
        <strong>
          {active && metrics.samples ? metrics.rms.toFixed(1) : "—"}{" "}
          <small>dBFS</small>
        </strong>
      </div>
      <div className="measurement">
        <Gauge size={18} aria-hidden />
        <span>
          {sourceOptions.kind === "soapy"
            ? "Converted IQ clipping"
            : "ADC clipping"}
        </span>
        <strong
          className={active && metrics.clipping > 1 ? "warning-text" : ""}
        >
          {active && metrics.samples ? metrics.clipping.toFixed(2) : "—"}{" "}
          <small>%</small>
        </strong>
      </div>
      <div className="measurement">
        <Cpu size={18} aria-hidden />
        <span>DSP processing</span>
        <strong>
          {active && metrics.samples ? Math.round(metrics.cpu) : "—"}{" "}
          <small>% of block time</small>
        </strong>
      </div>
      <div className="measurement">
        <Layers3 size={18} aria-hidden />
        <span>Worker backlog</span>
        <strong>
          {active ? metrics.backlog : "—"} <small>blocks</small>
        </strong>
      </div>
    </CollapsibleSection>
  );
};

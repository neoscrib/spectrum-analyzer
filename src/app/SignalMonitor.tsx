import {receiverStatus} from "./metrics";
import {Activity} from "lucide-react";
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
          <Activity size={18} />
          <span>Signal monitor</span>
          <small>{receiverStatus(source)}</small>
        </div>
      }
      className="signal-strip panel"
      aria-label="Signal measurements"
    >
      <div className="measurement">
        <span>Input power</span>
        <strong>
          {active && metrics.samples ? metrics.rms.toFixed(1) : "—"}{" "}
          <small>dBFS</small>
        </strong>
      </div>
      <div className="measurement">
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
        <span>DSP processing</span>
        <strong>
          {active && metrics.samples ? Math.round(metrics.cpu) : "—"}{" "}
          <small>% of block time</small>
        </strong>
      </div>
      <div className="measurement">
        <span>Worker backlog</span>
        <strong>
          {active ? metrics.backlog : "—"} <small>blocks</small>
        </strong>
      </div>
    </CollapsibleSection>
  );
};

import {Cpu} from "lucide-react";
import {AccelerationControl} from "../components/AccelerationControl";
import {CollapsibleSection} from "../components/CollapsibleSection";
import {useAnalyzer} from "./useAnalyzer";

export const ProcessingControls: React.FC = () => {
  const {
    hardware: {settings, setSettings, active, busy},
    speech: {speechEnabled},
    plotState: {spectrumVisible, setSpectrumVisible, setSpectrumOpen, setFrozen}
  } = useAnalyzer();

  return (
    <CollapsibleSection
      className="processing-panel"
      title="Processing"
      aria-label="Processing"
      icon={Cpu}
    >
      <AccelerationControl
        value={settings.acceleration}
        speechEnabled={speechEnabled}
        disabled={active || busy || speechEnabled}
        onChange={(acceleration) => setSettings((s) => ({...s, acceleration}))}
      />
      <label className="checkbox-label spectrum-visibility">
        <input
          type="checkbox"
          checked={spectrumVisible}
          aria-controls="rf-spectrum"
          onChange={(e) => {
            setSpectrumVisible(e.target.checked);
            setSpectrumOpen(true);
            setFrozen(false);
          }}
        />
        Show spectrum &amp; waterfall
      </label>
    </CollapsibleSection>
  );
};

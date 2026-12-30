import {FileAudio} from "lucide-react";
import {CollapsibleSection} from "./CollapsibleSection";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";
import type {IqReplayRequest} from "../recording/replay";
import {IqReplayControls} from "./IqReplayControls";

interface ISpectrumReplayProps {
  settings: Settings;
  active: boolean;
  busy: boolean;
  replay: ReplayState | null;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
}

export const SpectrumReplay: React.FC<ISpectrumReplayProps> = ({
  settings,
  active,
  busy,
  replay,
  onReplay,
  onStop
}) => {
  return (
    <CollapsibleSection
      icon={FileAudio}
      className="panel receiver-source"
      aria-label="Spectrum IQ replay"
      title="Spectrum IQ replay"
      header={<h2>Spectrum IQ replay</h2>}
    >
      <p className="caption">
        Inspect full-band CU8, CS16 or CF32 captures from 48 kSPS to 20 MSPS.
      </p>
      <IqReplayControls
        label="Spectrum"
        className="gps-controls"
        settings={{...settings, decoder: "none"}}
        active={active}
        busy={busy}
        replay={replay}
        onReplay={onReplay}
        onStop={onStop}
      />
    </CollapsibleSection>
  );
};

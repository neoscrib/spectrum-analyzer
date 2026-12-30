import {Summary} from "./Summary";
import {Satellite} from "lucide-react";
import type {Archive} from "../goes/archive";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";
import type {IqReplayRequest} from "../recording/replay";
import {CollapsibleSection} from "./CollapsibleSection";
import {IqReplayControls} from "./IqReplayControls";
import "./goes.css";
import {GoesImagery} from "./GoesImagery";
import {GoesStats} from "./GoesStats";
import {GoesFiles} from "./GoesFiles";

interface IGoesPanelProps {
  archive: Archive | null;
  settings: Settings;
  active: boolean;
  busy: boolean;
  replay: ReplayState | null;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
}

export const GoesPanel: React.FC<IGoesPanelProps> = (p) => {
  const s = p.archive?.status;
  const signalStatus = () => {
    if (!p.active) {
      if (s?.source === "replay") {
        return "Replay ended";
      }
      return "Stopped";
    }
    if (s?.locked) {
      return "Frame lock";
    }
    return "Acquiring";
  };
  const renderSourceNote = () => {
    if (s?.source === "test") {
      return (
        <p className="p25-test-note">
          GENERATED IQ · Simulated imagery and messages
        </p>
      );
    }
    if (s?.source === "replay") {
      return (
        <p className="p25-test-note">
          IQ REPLAY · Images and weather bulletins are from a recording.
        </p>
      );
    }
    return (
      <p className="caption">
        Aim a fixed L-band dish at GOES East or West. Use a 1.7 GHz feed and
        filtered LNA. Bias power is controlled by your hardware.
      </p>
    );
  };

  return (
    <CollapsibleSection
      icon={Satellite}
      className="ais-panel goes-panel"
      title="GOES HRIT / EMWIN"
      aria-label="GOES reception"
      header={
        <div className="nfm-heading">
          <h2>
            GOES HRIT / EMWIN <small>1694.1 MHz · WASM</small>
          </h2>
          <span
            className={`chip ${s?.locked && p.active ? "goes-locked" : ""}`}
            role="status"
          >
            {signalStatus()}
          </span>
        </div>
      }
    >
      {renderSourceNote()}
      <GoesStats s={s} />
      <div className="goes-products">
        {p.archive?.scans.length ? (
          <GoesImagery scans={p.archive.scans} mode={p.settings.acceleration} />
        ) : (
          <div className="goes-empty">
            <Satellite size={32} />
            <h3>Waiting for imagery</h3>
            <p className="caption">
              {s?.locked
                ? "Frames received. Image rows appear after the next image header."
                : "Select the GOES test signal, replay IQ or connect your receiver."}
            </p>
          </div>
        )}
        <GoesFiles files={p.archive?.files ?? []} />
      </div>
      <p className="caption">
        Session history holds up to 16 scans (96 MiB) and 120 files (32 MiB).
        Save products before restarting or retuning.
      </p>
      <details className="ais-details">
        <Summary>Replay GOES IQ</Summary>
        <p className="caption">
          Use 1.5–6 MSPS IQ containing 1694.1 MHz. Stereo IQ WAV uses the file’s
          sample rate and the current capture center.
        </p>
        <IqReplayControls
          label="GOES"
          className="ais-controls"
          settings={p.settings}
          active={p.active}
          busy={p.busy}
          replay={p.replay}
          onReplay={p.onReplay}
          onStop={p.onStop}
        />
      </details>
    </CollapsibleSection>
  );
};

export default GoesPanel;

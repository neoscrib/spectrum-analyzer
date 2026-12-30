import type {NxdnSpeechPreferences} from "../nxdn/speech";
import {useState} from "react";
import {RadioTower} from "lucide-react";
import {parseRecord} from "../json";
import type {DmrControls} from "../dmr/model";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";
import type {IqReplayRequest} from "../recording/replay";
import {
  channelsInBand,
  defaultNxdn,
  type NxdnBatch,
  type NxdnOptions
} from "../nxdn/model";
import {NxdnPlan} from "./NxdnPlan";
import {DmrVoice} from "./DmrVoice";
import {CollapsibleSection} from "./CollapsibleSection";
import {Summary} from "./Summary";
import {IqReplayControls} from "./IqReplayControls";

const labelKey = "spectrum.nxdn.radios.v1";
const readLabels = (): Record<string, string> => {
  try {
    const entries = Object.entries(
      parseRecord(localStorage.getItem(labelKey) ?? "{}")
    );
    return Object.fromEntries(
      entries.filter((pair): pair is [string, string] => {
        const [id, value] = pair;
        return (
          /^[1-9]\d{0,4}$/.test(id) &&
          Number(id) <= 65535 &&
          typeof value === "string" &&
          value.length <= 64
        );
      })
    );
  } catch {
    return {};
  }
};

interface INxdnPanelProps {
  settings: Settings;
  batch: NxdnBatch | null;
  busy: boolean;
  active: boolean;
  playing: boolean;
  onControls: (controls: DmrControls) => void;
  onSpeechPreferences: (prefs: NxdnSpeechPreferences) => void;
  onApply: (options: NxdnOptions) => Promise<boolean>;
  replay: ReplayState | null;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
}
export const NxdnPanel: React.FC<INxdnPanelProps> = ({
  settings,
  batch,
  busy,
  active,
  playing,
  onControls,
  onSpeechPreferences,
  onApply,
  replay,
  onReplay,
  onStop
}) => {
  const [labels, setLabels] = useState(readLabels);
  const options = settings.nxdn ?? defaultNxdn;
  const [storageIssue, setStorageIssue] = useState(false);
  const channels = active && batch ? batch.channels : channelsInBand(settings);
  const fixed = busy || replay?.phase === "playing";
  const status = () => {
    if (!active) {
      return batch ? "Stopped" : "Ready";
    }
    if (batch?.source === "test") {
      return "Test signal";
    }
    if (batch?.source === "replay") {
      return "IQ replay";
    }
    return batch?.calls.some((call) => !call.End) ? "Receiving" : "Listening";
  };

  return (
    <CollapsibleSection
      icon={RadioTower}
      className="ais-panel dmr-panel nxdn-panel"
      title="NXDN48 digital voice"
      aria-label="NXDN reception"
      header={
        <div className="nfm-heading">
          <h2>
            NXDN48 digital voice <small>6.25 kHz · WASM</small>
          </h2>
          <span className="chip">{status()}</span>
        </div>
      }
    >
      <p className="caption">
        Tune a 6.25 kHz traffic channel or monitor several together. Only
        confirmed clear voice plays.{" "}
        {batch?.source === "test" &&
          "Generated tones and a privacy-marked call."}
      </p>
      <div className="ais-detail-readings">
        {[
          ["Channels in capture", channels.length],
          ["Radio access numbers", batch?.codes.join(", ") || "—"],
          ["Valid frames", batch?.frames ?? 0],
          ["Voice · 20 ms slots", batch?.voice ?? 0],
          [
            "Fast control · valid / failed",
            (batch?.facch ?? 0) + " / " + (batch?.failed ?? 0)
          ],
          ["Rejected sync candidates", batch?.rejected ?? 0]
        ].map(([name, value]) => (
          <div key={name}>
            <span>{name}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <NxdnPlan
        options={options}
        channels={channels}
        fixed={fixed}
        onApply={onApply}
      />
      {batch?.source === "replay" && !active && (
        <p className="caption">
          Recent calls and frame counts are from IQ replay. Your live channel
          plan is restored.
        </p>
      )}
      {!!batch?.filtered && (
        <p className="caption">
          {batch.filtered} frames excluded by the RAN filter.
        </p>
      )}
      {storageIssue && (
        <p role="alert">Radio aliases will only last for this session.</p>
      )}
      <DmrVoice
        channels={channels}
        batch={batch}
        active={active}
        playing={playing}
        onControls={onControls}
        onSpeechPreferences={onSpeechPreferences}
        labels={labels}
        onLabels={(value) => {
          setLabels(value);
          try {
            localStorage.setItem(labelKey, JSON.stringify(value));
            setStorageIssue(false);
          } catch {
            setStorageIssue(true);
          }
        }}
      />
      <details className="ais-details ais-replay">
        <Summary>Replay NXDN IQ</Summary>
        <p className="caption">
          Use 2.4 MSPS CU8. SigMF can restore the saved channel plan or identify
          channels from NXDN48 annotations. Without metadata, use your current
          center frequency and channel plan. Fast replay skips audio and
          transcription.
        </p>
        <IqReplayControls
          label="NXDN"
          className="ais-controls"
          settings={settings}
          active={active}
          busy={busy}
          replay={replay}
          onReplay={onReplay}
          onStop={onStop}
        />
      </details>
    </CollapsibleSection>
  );
};

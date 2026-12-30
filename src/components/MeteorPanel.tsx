import {Orbit} from "lucide-react";
import {CollapsibleSection} from "./CollapsibleSection";
import type {MeteorBiasCommand} from "../meteor/bias";
import {MeteorBiasControls} from "./MeteorBiasControls";
import {useState} from "react";
import type {Settings} from "../model";
import type {MeteorOptions, MeteorStatus, ChannelImage} from "../meteor/model";
import {defaultLiveDoppler} from "../meteor/live-doppler";
import type {ReplayOptions} from "../meteor/types";
import type {IqSource} from "../meteor/iq";
import {parseTle, tleAgeDays} from "../meteor/tracking";
import type {ReplayState} from "../radio";
import type {NoteTarget} from "../library/db";
import type {MeteorPassPrediction} from "./MeteorPassList";
import {MeteorDiagnostics} from "./MeteorDiagnostics";
import {MeteorSettings} from "./MeteorSettings";
import {useMeteorReplay} from "./useMeteorReplay";
import {MeteorReplay} from "./MeteorReplay";
import {MeteorImages} from "./MeteorImages";

export interface MeteorReplayRequest {
  file: File;
  source: IqSource;
  settings: Settings;
  options: ReplayOptions;
}
interface IMeteorPanelProps {
  settings: Settings;
  passSettings: Settings;
  capture?: string | undefined;
  onNote: (target: NoteTarget) => void;
  status: MeteorStatus | null;
  images: ChannelImage[];
  constellation: Float32Array | null;
  source: string;
  busy: boolean;
  replay: ReplayState | null;
  onApply: (options: MeteorOptions, frequency?: number) => Promise<boolean>;
  onReplay: (request: MeteorReplayRequest) => Promise<void>;
  onBiasControl: (command: MeteorBiasCommand) => void;
}

export const MeteorPanel: React.FC<IMeteorPanelProps> = ({
  settings,
  passSettings,
  capture,
  onNote,
  status,
  images,
  constellation,
  source,
  busy,
  replay,
  onApply,
  onReplay,
  onBiasControl
}) => {
  const [draft, setDraft] = useState(settings.meteor);
  const [error, setError] = useState("");
  const controls = useMeteorReplay({
    settings,
    setDraft,
    draft,
    setError,
    onReplay
  });
  const {setOptions, file, startReplay, preparing, options} = controls;
  const [prediction, setPrediction] = useState<MeteorPassPrediction | null>(
    null
  );
  const patch = (p: Partial<MeteorOptions>) =>
    setDraft((d) => defaultLiveDoppler({...d, ...p}));
  const replaying = source === "replay";
  const biasCommand = (command: MeteorBiasCommand) => {
    const replayContext =
      source === "replay" || (source === "idle" && status?.bias?.replay);
    if (replayContext) {
      if (command.action === "apply") {
        setOptions((o) => ({...o, frequencyOffsetHz: command.biasHz}));
      }
      if (command.action === "auto") {
        setOptions((o) => ({...o, autoBias: command.enabled}));
      }
      if (source === "replay") {
        onBiasControl(command);
      }
    } else {
      if (command.action === "apply") {
        patch({frequencyBiasHz: command.biasHz});
      }
      if (command.action === "auto") {
        patch({autoBias: command.enabled});
      }
      onBiasControl(command);
    }
  };
  const applyOptions = async (frequency?: number) => {
    try {
      const next = defaultLiveDoppler(draft);
      setDraft(next);
      if (next.doppler) {
        const sat = parseTle(next.tle, next.satellite);
        if (Math.abs(tleAgeDays(sat)) > 14) {
          throw Error(
            "Refresh Meteor orbital elements before enabling live Doppler (TLE older than 14 days)."
          );
        }
      }
      setError("");
      await onApply(next, frequency);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const fresh =
    status?.lastFrameSample !== null &&
    status?.lastFrameSample !== undefined &&
    status.samples - status.lastFrameSample < status.sampleRate * 2;
  const signalStatus = () => {
    if (source === "idle") {
      return "Stopped";
    }
    if (fresh) {
      return "Frames synchronized";
    }
    if (status?.pll) {
      return "Carrier tracking · awaiting frames";
    }
    return "Acquiring";
  };

  return (
    <CollapsibleSection
      icon={Orbit}
      className="meteor-panel"
      aria-label="Meteor-M decoder"
      title="Meteor-M decoder"
      header={
        <div className="section-heading">
          <div>
            <h2>
              Meteor-M <small>LRPT · WASM</small>
            </h2>
            <p className="caption">
              Shared I/Q → frequency correction → FIR / RRC → timing + carrier
              recovery → Viterbi / RS → packets → imagery
            </p>
          </div>
          <span className={`chip ${fresh ? "locked" : ""}`}>
            {signalStatus()}
          </span>
        </div>
      }
    >
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      <MeteorDiagnostics constellation={constellation} status={status} />
      <MeteorBiasControls
        status={status?.bias}
        active={source !== "idle"}
        canEstimateFile={Boolean(file)}
        onEstimateFile={() => void startReplay(true)}
        busy={busy || preparing}
        automatic={
          source === "replay" || (source === "idle" && status?.bias?.replay)
            ? (options.autoBias ?? true)
            : (settings.meteor.autoBias ?? true)
        }
        doppler={
          source === "replay" || (source === "idle" && status?.bias?.replay)
            ? Boolean(options.historicalDoppler)
            : settings.meteor.doppler
        }
        onCommand={biasCommand}
      />
      <MeteorSettings
        setError={setError}
        draft={draft}
        patch={patch}
        setPrediction={setPrediction}
        busy={busy}
        replaying={replaying}
        applyOptions={applyOptions}
        prediction={prediction}
      />
      <MeteorReplay
        controls={controls}
        replay={replay}
        busy={busy}
        source={source}
        setError={setError}
        setDraft={setDraft}
        settings={settings}
      />
      <MeteorImages
        capture={capture}
        images={images}
        onNote={onNote}
        passSettings={passSettings}
        status={status}
        source={source}
      />
    </CollapsibleSection>
  );
};

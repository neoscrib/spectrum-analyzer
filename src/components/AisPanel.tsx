import {Summary} from "./Summary";
import {Ship} from "lucide-react";
import {useEffect, useState} from "react";
import {CollapsibleSection} from "./CollapsibleSection";
import type {AisBatch, AisMessage, AisOptions} from "../ais/model";
import {generatedReceiver} from "../sources/provenance";
import type {IqReplayRequest} from "../recording/replay";
import {IqReplayControls} from "./IqReplayControls";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";
import {AisVessels} from "./AisVessels";
import {AisVesselDetails} from "./AisVesselDetails";
import {AisSettings} from "./AisSettings";
import {AisDiagnostics} from "./AisDiagnostics";
import {AisMessages} from "./AisMessages";
import {AisMap} from "./AisMap";
import {useAisVessels} from "./useAisVessels";
import {formatAisNumber} from "./ais-format";

interface IAisPanelProps {
  batch: AisBatch | null;
  settings: Settings;
  active: boolean;
  busy: boolean;
  backlog: number;
  replay: ReplayState | null;
  onApply: (options: AisOptions) => Promise<unknown>;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
}
export const AisPanel: React.FC<IAisPanelProps> = (p) => {
  const o = p.settings.ais;
  const b = p.batch;
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!b || b.source === "replay") {
      setNow(b?.seconds ?? 0);
      return;
    }
    // Live snapshots retain their original reference time while this panel is
    // unmounted. Returning later must not make old vessel fields look fresh.
    const reference = b.referenceTime ? Date.parse(b.referenceTime) : NaN;
    const current = Number.isFinite(reference)
      ? Math.max(b.seconds, (Date.now() - reference) / 1000)
      : b.seconds;
    setNow(current);
    const received = performance.now();
    const timer = setInterval(
      () => setNow(current + (performance.now() - received) / 1000),
      500
    );
    return () => clearInterval(timer);
  }, [b]);
  const [selected, setSelected] = useState<string | null>(null);
  const view = useAisVessels({now, o, b});
  const [error, setError] = useState("");
  const [message, setMessage] = useState<AisMessage | null>(null);
  useEffect(() => {
    if (!b) {
      setSelected(null);
      setMessage(null);
    }
  }, [!!b]);
  const currentVessels =
    b?.vessels.filter((v) => now - v.lastSeen <= o.expireSeconds) ?? [];
  const vessel = currentVessels.find((v) => v.mmsi === selected);

  return (
    <CollapsibleSection
      icon={Ship}
      className="ais-panel"
      title="AIS maritime vessels"
      aria-label="AIS reception"
      header={
        <div className="nfm-heading">
          <h2>
            AIS <small>161.975 / 162.025 MHz · WASM</small>
          </h2>
          <span className="chip">{p.active ? "Receiving" : "Stopped"}</span>
        </div>
      }
    >
      {b?.source === "test" && (
        <p className="p25-test-note">
          GENERATED RF TEST ·{" "}
          {generatedReceiver(b.input.metadata) ? (
            `${generatedReceiver(b.input.metadata)}; not received vessel RF.`
          ) : (
            <>
              demonstration ships, base station, navigation aid and SAR
              aircraft. These are synthetic AIS transmissions decoded from IQ,
              not nearby vessels.
            </>
          )}
        </p>
      )}
      <p className="caption">
        Receive-only AIS vessel tracking. Transmitted identities, positions and
        voyage details are unverified self-reports. No vessel service or
        internet connection is needed to decode; OpenStreetMap tiles are
        optional.
      </p>
      {b?.source === "replay" && (
        <p className="caption">
          Recorded IQ · {b.referenceTime ?? "capture time unknown"} · recording
          sample time controls position freshness.
        </p>
      )}
      <div className="nfm-readings" data-testid="ais-summary">
        <div>
          <span>Active / positioned</span>
          <strong>
            {currentVessels.length} /{" "}
            {currentVessels.filter((v) => view.location(v)).length}
          </strong>
        </div>
        <div>
          <span>Unique MMSIs observed</span>
          <strong>
            {b?.input.uniqueCapped ? "≥" : ""}
            {b?.stats.unique ?? 0}
          </strong>
        </div>
        <div>
          <span>Valid AIS 1 / AIS 2 frames</span>
          <strong>
            {b?.stats.channels.find((c) => c.channel === "A")?.valid ?? 0} /{" "}
            {b?.stats.channels.find((c) => c.channel === "B")?.valid ?? 0}
          </strong>
        </div>
        <div>
          <span>DSP / RF time</span>
          <strong>
            {formatAisNumber(b?.stats.processingMs, 0)} ms /{" "}
            {formatAisNumber(b?.seconds ?? 0, 2)} s
          </strong>
        </div>
      </div>
      <AisMap
        now={now}
        o={o}
        selected={selected}
        setSelected={setSelected}
        view={view}
      />
      <AisVessels
        selected={selected}
        setSelected={setSelected}
        now={now}
        o={o}
        view={view}
      />
      {vessel && (
        <AisVesselDetails vessel={vessel} setMessage={setMessage} view={view} />
      )}
      <AisSettings
        o={o}
        b={b}
        setError={setError}
        busy={p.busy}
        active={p.active}
        onApply={p.onApply}
      />
      <AisDiagnostics b={b} backlog={p.backlog} settings={p.settings} />
      <AisMessages b={b} o={o} setMessage={setMessage} message={message} />
      <details className="ais-details ais-replay">
        <Summary>Replay AIS IQ</Summary>
        <p className="caption">
          CU8, signed 16-bit LE and float32 LE are supported. Dual-channel
          reception needs both channels in band and at least 96 kSPS;
          single-channel recordings need at least 48 kSPS and the appropriate
          AIS channel selected.
        </p>
        <IqReplayControls
          label="AIS"
          className="ais-controls"
          settings={p.settings}
          active={p.active}
          busy={p.busy}
          replay={p.replay}
          onReplay={p.onReplay}
          onStop={p.onStop}
        />
      </details>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </CollapsibleSection>
  );
};

export default AisPanel;

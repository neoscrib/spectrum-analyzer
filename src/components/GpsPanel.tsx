import {Summary} from "./Summary";
import {SatelliteDish} from "lucide-react";
import {useEffect, useState} from "react";
import {CollapsibleSection} from "./CollapsibleSection";
import {
  GPS_BANDWIDTH,
  gpsFrequency,
  validateGps,
  type GpsBatch,
  type GpsOptions
} from "../gps/model";
import type {Settings} from "../model";
import type {IqReplayRequest} from "../recording/replay";
import {IqReplayControls} from "./IqReplayControls";
import type {ReplayState} from "../radio";
import type {GpsDiagnostics} from "../gps/diagnostics";
import {GpsLossDiagnostics} from "./GpsLossDiagnostics";
import {GpsAcquisitionForm} from "./GpsAcquisitionForm";
import {GpsAdvanced} from "./GpsAdvanced";
import {GpsStatus} from "./GpsStatus";
import {GpsPosition} from "./GpsPosition";
import {GpsCorrelationEvidence} from "./GpsCorrelationEvidence";
import {GpsSatellites} from "./GpsSatellites";
import {GpsNavigation} from "./GpsNavigation";
import {GpsBandSelector} from "./GpsBandSelector";
import {GpsExport} from "./GpsExport";

interface IGpsPanelProps {
  batch: GpsBatch | null;
  diagnostics?: GpsDiagnostics | undefined;
  settings: Settings;
  active: boolean;
  busy: boolean;
  replay: ReplayState | null;
  onApply: (options: GpsOptions) => Promise<unknown>;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
}

export const GpsPanel: React.FC<IGpsPanelProps> = ({
  diagnostics,
  batch,
  settings,
  active,
  busy,
  replay,
  onApply,
  onReplay,
  onStop
}) => {
  const l2 = settings.gps.signal === "l2c";
  const name = l2 ? "GPS L2C" : "GPS L1 C/A";
  const formatPrns = (o: GpsOptions) =>
    o.prns.length === 32 && o.prns.every((n, i) => n === i + 1)
      ? "all"
      : o.prns.join(", ");
  const [draft, setDraft] = useState(settings.gps);
  const [prns, setPrns] = useState(formatPrns(settings.gps));
  const [error, setError] = useState("");
  useEffect(() => {
    setDraft(settings.gps);
    setPrns(formatPrns(settings.gps));
  }, [settings.gps]);
  const results = batch?.acquisition.results ?? [];
  const channels = batch?.channels ?? [];
  const fix = batch?.fix;
  const readOnly = busy || (active && batch?.source === "replay");
  const positionLabel = () => {
    if (fix) {
      if (active) {
        return "SDR position fix";
      }
      return "Last SDR position fix";
    }
    return "No position fix";
  };

  return (
    <CollapsibleSection
      icon={SatelliteDish}
      className="gps-panel"
      title={name}
      aria-label="GPS reception"
      header={
        <div className="nfm-heading">
          <h2>
            {name}{" "}
            <small>
              {(gpsFrequency(settings.gps) / 1e6).toFixed(3)} MHz · WASM
            </small>
          </h2>
          <span
            className={`chip${fix ? " gps-fix-chip" : ""}`}
            data-testid="gps-fix-status"
          >
            {positionLabel()}
          </span>
        </div>
      }
    >
      <GpsBandSelector
        batch={batch}
        l2={l2}
        settings={settings}
        readOnly={readOnly}
        active={active}
        replay={replay}
        onApply={onApply}
        setError={setError}
      />
      <GpsAcquisitionForm
        prns={prns}
        setPrns={setPrns}
        readOnly={readOnly}
        draft={draft}
        setDraft={setDraft}
        l2={l2}
      />
      <GpsAdvanced
        draft={draft}
        readOnly={readOnly}
        setDraft={setDraft}
        l2={l2}
      />
      <button
        className="button"
        disabled={readOnly}
        onClick={() =>
          void (async () => {
            setError("");
            try {
              const options = {
                ...draft,
                prns:
                  prns.trim().toLowerCase() === "all"
                    ? Array.from({length: 32}, (_, i) => i + 1)
                    : prns
                        .split(/[,\s]+/)
                        .filter(Boolean)
                        .map(Number)
              };
              validateGps(options);
              await onApply(options);
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            }
          })()
        }
      >
        {active ? "Apply & restart GPS" : "Save GPS settings"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <GpsStatus
        batch={batch}
        active={active}
        l2={l2}
        channels={channels}
        settings={settings}
      />
      {diagnostics && <GpsLossDiagnostics diagnostics={diagnostics} />}
      <GpsPosition fix={fix} batch={batch} active={active} l2={l2} />
      <GpsSatellites
        results={results}
        channels={channels}
        batch={batch}
        l2={l2}
      />
      <GpsCorrelationEvidence
        results={results}
        channels={channels}
        l2={l2}
        batch={batch}
      />
      <GpsNavigation batch={batch} l2={l2} />
      <GpsExport batch={batch} name={name} settings={settings} />
      <details className="gps-replay">
        <Summary>Replay GPS IQ</Summary>
        <p className="caption">
          CU8, signed 16-bit little-endian and float32 little-endian at 2.046–8
          MSPS. Legacy SigMF “ci16” is interpreted as little-endian.
        </p>
        <IqReplayControls
          label="GPS"
          className="gps-controls"
          settings={{
            ...settings,
            decoder: "gps",
            channel: gpsFrequency(settings.gps),
            bandwidth: GPS_BANDWIDTH
          }}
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

export default GpsPanel;

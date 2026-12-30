import {decoders} from "../decoders";
import {Siren} from "lucide-react";
import {CollapsibleSection} from "./CollapsibleSection";
import {useEffect, useRef, useState, type RefObject} from "react";
import type {Settings} from "../model";
import type {SameBatch, SameOptions, SameRecord} from "../same/model";
import {SameHistory} from "../same/history";
import type {IqReplayRequest} from "../recording/replay";
import type {ReplayState} from "../radio";
import {SameAlertHistory} from "./SameAlertHistory";
import {SameDiagnostics} from "./SameDiagnostics";
import {SameRecordings} from "./SameRecordings";

interface ISamePanelProps {
  settings: Settings;
  queue: RefObject<SameBatch[]>;
  sessionKey: number;
  active: boolean;
  busy: boolean;
  onOptions: (options: SameOptions) => void;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  replay: ReplayState | null;
  onStop: () => Promise<void>;
}

export const SamePanel: React.FC<ISamePanelProps> = ({
  settings,
  queue,
  sessionKey,
  active,
  busy,
  onOptions,
  onReplay,
  replay,
  onStop
}) => {
  const supported = !!decoders.find((d) => d.id === settings.decoder)
    ?.supportsSame;
  const history = useRef(new SameHistory());
  const [records, setRecords] = useState<SameRecord[]>([]);
  const [diagnostics, setDiagnostics] = useState<Record<string, SameBatch>>({});
  const [expanded, setExpanded] = useState(settings.same.enabled);
  const [error, setError] = useState("");
  const fileWorker = useRef<Worker | null>(null);
  const imported = useRef<SameBatch[]>([]);
  useEffect(() => {
    history.current = new SameHistory();
    queue.current = [];
    imported.current = [];
    setRecords([]);
    setDiagnostics({});
  }, [sessionKey, queue]);
  useEffect(() => {
    if (settings.same.enabled) {
      setExpanded(true);
    }
  }, [settings.same.enabled]);
  useEffect(() => {
    if (!supported) {
      return;
    }
    const timer = setInterval(() => {
      if (!queue.current.length && !imported.current.length) {
        return;
      }
      const batches = [
        ...queue.current.splice(0),
        ...imported.current.splice(0)
      ];
      if (!batches.length) {
        return;
      }
      let changed = false;
      const status: Record<string, SameBatch> = {};
      for (const batch of batches) {
        const received = new Date();
        const anchor = batch.referenceTime
          ? new Date(batch.referenceTime)
          : received;
        history.current.ingest(batch, received, anchor);
        changed ||= batch.events.length > 0;
        if (batch.diagnostics) {
          status[batch.stream] = batch;
        }
      }
      if (changed) {
        setRecords(history.current.records.map((r) => ({...r})));
      }
      if (Object.keys(status).length) {
        setDiagnostics((old) =>
          Object.fromEntries(Object.entries({...old, ...status}).slice(-32))
        );
      }
    }, 250);
    return () => clearInterval(timer);
  }, [queue, supported]);
  useEffect(() => () => fileWorker.current?.terminate(), []);
  const decodingState = () => {
    if (supported && settings.same.enabled) {
      if (active) {
        if (Object.keys(diagnostics).length) {
          return "Listening to demodulated audio";
        }
        return "Enabling · awaiting audio";
      }
      return "Enabled · receiver stopped";
    }
    return "Disabled";
  };

  return (
    <CollapsibleSection
      hidden={!supported}
      icon={Siren}
      className="decoder-details same-panel"
      aria-label="EAS/SAME reception"
      title="EAS / SAME"
      defaultOpen={false}
      header={
        <div className="decoder-heading">
          <h2>EAS / SAME</h2>
          <span className="chip">{decodingState()}</span>
        </div>
      }
    >
      <div className="same-controls">
        <label className="checkbox-label">
          <input
            type="checkbox"
            aria-label="Decode EAS/SAME"
            checked={settings.same.enabled}
            disabled={!supported || busy}
            onChange={(e) =>
              onOptions({...settings.same, enabled: e.target.checked})
            }
          />{" "}
          Decode EAS/SAME
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            aria-label="Detect attention tones"
            checked={settings.same.attention}
            disabled={busy}
            onChange={(e) =>
              onOptions({...settings.same, attention: e.target.checked})
            }
          />{" "}
          Detect attention tones
        </label>
      </div>
      <p className="caption">
        One audio decoder for AM, NFM and WFM · before squelch, code filtering
        and speaker volume. Experimental receiver; use a dedicated emergency
        alert radio for warnings.
      </p>
      <SameAlertHistory
        records={records}
        expanded={expanded}
        setExpanded={setExpanded}
      />
      <SameDiagnostics records={records} diagnostics={diagnostics} />
      <SameRecordings
        setError={setError}
        setExpanded={setExpanded}
        fileWorker={fileWorker}
        imported={imported}
        settings={settings}
        supported={supported}
        records={records}
        active={active}
        busy={busy}
        replay={replay}
        onReplay={onReplay}
        onStop={onStop}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </CollapsibleSection>
  );
};

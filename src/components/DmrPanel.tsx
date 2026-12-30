import {Summary} from "./Summary";
import {RadioTower} from "lucide-react";
import type {ReceiverInfo} from "../sources/model";
import type {AcquireSurvey} from "../dmr/discovery";
import {DmrCapacity} from "./DmrCapacity";
import {DmrMonitor} from "./DmrMonitor";
import {additionalChannels, monitorFrequencies} from "../dmr/monitor";
import {DmrVoice} from "./DmrVoice";
import {useEffect, useMemo, useState} from "react";
import {CollapsibleSection} from "./CollapsibleSection";
import type {IqReplayRequest} from "../recording/replay";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";
import type {DmrOptions, DmrBatch, DmrControls} from "../dmr/model";
import {mhz} from "./dmr-format";
import {DmrOptionsForm} from "./DmrOptionsForm";
import {DmrInspector} from "./DmrInspector";
import {DmrReplay} from "./DmrReplay";
import {DmrMap} from "./DmrMap";
import {DmrFleet} from "./DmrFleet";
import {DmrEntity} from "./DmrEntity";
import {DmrExports} from "./DmrExports";
import {useDmrFleet} from "./useDmrFleet";

export interface IDmrPanelProps {
  receiver: ReceiverInfo;
  onAcquire: AcquireSurvey;
  fixed: boolean;
  playing: boolean;
  onControls: (controls: DmrControls) => void;
  batch: DmrBatch | null;
  settings: Settings;
  active: boolean;
  busy: boolean;
  replay: ReplayState | null;
  onApply: (
    options: DmrOptions,
    tune?: Pick<Settings, "center" | "channel">
  ) => Promise<boolean>;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
}

export const DmrPanel: React.FC<IDmrPanelProps> = (p) => {
  const {
    settings: {dmr: o},
    batch
  } = p;
  const [tick, setTick] = useState(Date.now);
  useEffect(() => {
    if (!batch || batch.source === "replay") {
      return;
    }
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [p.active, batch?.source]);
  const now =
    batch && batch.source !== "replay" && batch.referenceTime
      ? Math.max(batch.seconds, (tick - Date.parse(batch.referenceTime)) / 1000)
      : (batch?.seconds ?? 0);
  const b = useMemo(
    () =>
      batch && {
        ...batch,
        calls: batch.calls?.filter((c) => now - c.last < o.retention),
        observations: batch.observations.filter(
          (v) => now - v.at < o.retention
        ),
        events: batch.events.filter((v) => now - v.At < o.retention)
      },
    [batch, now, o.retention]
  );
  const {
    labels,
    saveLabels,
    fleet,
    chosen,
    setSelected,
    query,
    setQuery,
    sort,
    setSort,
    selected
  } = useDmrFleet({b, now, o});
  const receiverStatus = () => {
    if (p.active) {
      if (b?.source === "replay") {
        return "Replay";
      }
      return "Receiving";
    }
    return "Stopped";
  };
  // After replay the form edits live settings again. Keep the last batch's
  // frequency order for its call history, even when the two lists differ.
  const monitored =
    (p.active ? b?.monitoredHz : undefined) ??
    (additionalChannels(o).length
      ? monitorFrequencies(p.settings, p.settings.sampleRate)
      : undefined);
  const description = () => {
    if (b?.capacity?.following) {
      return "Monitoring both slots of each mapped repeater in the capture.";
    }
    if (monitored) {
      return "Monitoring both slots on each in-band frequency. Capacity Plus detection uses the tuned channel.";
    }
    return "Tune the decoder to a 12.5 kHz DMR channel. Both slots are monitored.";
  };
  const sourceLabel = () => {
    if (b?.source === "test") {
      return "Generated IQ · test tones and synthetic fleet. ";
    }
    if (b?.source === "replay") {
      return "Recording · positions and age use replay time. ";
    }
    return "";
  };

  return (
    <CollapsibleSection
      icon={RadioTower}
      className="ais-panel dmr-panel"
      title="DMR voice & data"
      aria-label="DMR reception"
      header={
        <div className="nfm-heading">
          <h2>
            DMR voice & data{" "}
            <small>{mhz(b?.frequency ?? p.settings.channel)} MHz · WASM</small>
          </h2>
          <span className="chip">{receiverStatus()}</span>
        </div>
      }
    >
      <p className="caption">
        {sourceLabel()}
        {description()} Audio is withheld for privacy indications, protection
        flags and unsupported voice formats.
      </p>
      <div className="ais-detail-readings">
        {[
          ["RF bursts", b?.bursts],
          ["Data packets", b?.packets],
          ["Rejected / incomplete", b?.rejected],
          ["Privacy indicated", b?.privacy],
          ["Protected bursts", b?.protected],
          ["Unsupported bursts", b?.unsupported],
          ["Retained fixes", b?.observations.length],
          [
            "DSP / RF time",
            b &&
              Math.round(b.processingMs) +
                " ms / " +
                b.seconds.toFixed(1) +
                " s"
          ]
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <strong>{v ?? 0}</strong>
          </div>
        ))}
      </div>
      <DmrMonitor
        settings={p.settings}
        monitored={monitored}
        disabled={p.busy || (p.active && !!p.replay)}
        onApply={p.onApply}
      />
      <DmrCapacity
        key={JSON.stringify(o.capacity)}
        receiver={p.receiver}
        onAcquire={p.onAcquire}
        options={o}
        channel={p.settings.channel}
        batch={b}
        active={p.active}
        fixed={p.fixed}
        disabled={p.busy || (p.active && !!p.replay)}
        onApply={p.onApply}
      />
      <DmrVoice
        batch={b}
        monitored={b ? b.monitoredHz : monitored}
        active={p.active}
        playing={p.playing}
        labels={labels}
        onLabels={saveLabels}
        onControls={p.onControls}
      />
      <DmrOptionsForm {...p} />
      <DmrReplay
        settings={p.settings}
        active={p.active}
        busy={p.busy}
        replay={p.replay}
        onReplay={p.onReplay}
        onStop={p.onStop}
      />
      <DmrMap
        fleet={fleet}
        labels={labels}
        o={o}
        chosen={chosen}
        setSelected={setSelected}
      />
      <DmrFleet
        query={query}
        setQuery={setQuery}
        sort={sort}
        setSort={setSort}
        fleet={fleet}
        selected={selected}
        setSelected={setSelected}
        labels={labels}
        now={now}
      />
      {chosen && (
        <DmrEntity chosen={chosen} labels={labels} saveLabels={saveLabels} />
      )}
      <details className="ais-details" open>
        <Summary>
          Protocol inspector · {b?.events.length ?? 0} retained events
        </Summary>
        {b ? (
          <DmrInspector b={b} />
        ) : (
          <p className="caption">
            Start a receiver, replay a recording or try the DMR test signal.
          </p>
        )}
      </details>
      <DmrExports b={b} labels={labels} />
      <p className="caption">
        Exports include all retained records regardless of filters. PCAP
        includes full plaintext IP payloads where the packet and capture time
        are available.
      </p>
    </CollapsibleSection>
  );
};

export default DmrPanel;

import {Summary} from "./Summary";
import {Plane} from "lucide-react";
import {CollapsibleSection} from "./CollapsibleSection";
import {useEffect, useMemo, useState, useRef, type RefObject} from "react";
import type {AdsbBatch} from "../adsb/model";
import type {Settings} from "../model";
import {download} from "../meteor/iq";
import type {IqReplayRequest} from "../recording/replay";
import type {ReplayState} from "../radio";
import {IqReplayControls} from "./IqReplayControls";
import {AdsbTable} from "./AdsbTable";
import {AdsbDetails} from "./AdsbDetails";
import {AdsbSettings} from "./AdsbSettings";
import {AdsbMapView} from "./AdsbMapView";
import {formatAdsbNumber} from "./adsb-format";

interface IAdsbPanelProps {
  queue: RefObject<AdsbBatch[]>;
  session: number;
  settings: Settings;
  busy: boolean;
  active: boolean;
  backlog: number;
  onSettings: (s: Settings) => void;
  onReplay: (r: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
  replay: ReplayState | null;
}
export const AdsbPanel: React.FC<IAdsbPanelProps> = (p) => {
  const [batch, setBatch] = useState<AdsbBatch | null>(null);
  const [now, setNow] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState("");
  const latest = useRef<AdsbBatch | null>(null);
  const received = useRef(0);
  const active = useRef(p.active);
  active.current = p.active;
  useEffect(() => {
    latest.current = null;
    setBatch(null);
    setNow(0);
    setSelected(null);
  }, [p.session]);
  useEffect(() => {
    const id = setInterval(() => {
      const data = p.queue.current.splice(0);
      if (data.length) {
        latest.current = data.at(-1)!;
        received.current = performance.now();
        setBatch(latest.current);
      }
      const b = latest.current;
      if (b) {
        setNow(
          b.seconds +
            (active.current || b.source !== "replay"
              ? (performance.now() - received.current) / 1000
              : 0)
        );
      }
    }, 500);
    return () => clearInterval(id);
  }, [p.queue]);
  const aircraft = useMemo(
    () => batch?.aircraft.filter((a) => now - a.lastSeen <= 60) ?? [],
    [batch, now]
  );
  const chosen = batch?.aircraft.find((a) => a.id === selected);
  const stats = batch?.stats;
  const select = (id: string) => {
    setSelected(id);
  };
  const sourceLabel = () => {
    if (batch?.source === "test") {
      return "Generated IQ · synthetic aircraft";
    }
    if (batch?.source === "replay") {
      return "Recorded IQ replay";
    }
    return "Live receiver";
  };

  return (
    <CollapsibleSection
      icon={Plane}
      className="adsb-panel"
      aria-label="ADS-B aircraft tracking"
      title="Aircraft · 1090 MHz"
      header={
        <div className="section-heading">
          <div>
            <h2>Aircraft · 1090 MHz</h2>
            <p className="caption">
              Locally received Mode S / 1090ES · {sourceLabel()} ·{" "}
              {p.active ? "Receiving" : "Receiver stopped"}
            </p>
          </div>
          <span className="chip">
            {aircraft.length} aircraft ·{" "}
            {
              aircraft.filter((a) => a.position && now - a.position.at <= 15)
                .length
            }{" "}
            positions
          </span>
        </div>
      }
    >
      <AdsbMapView
        aircraft={aircraft}
        now={now}
        selected={selected}
        select={select}
        settings={p.settings}
      />
      <AdsbTable
        now={now}
        aircraft={aircraft}
        selected={selected}
        select={select}
        settings={p.settings}
      />
      {!aircraft.length && (
        <p className="caption">
          No aircraft received yet. Tune to 1090 MHz with a suitable antenna, or
          use the labeled test signal / recorded IQ replay. Identity-only
          messages remain visible without a position.
        </p>
      )}
      {chosen && <AdsbDetails chosen={chosen} now={now} batch={batch} />}
      <AdsbSettings
        setError={setError}
        settings={p.settings}
        onSettings={p.onSettings}
        busy={p.busy}
        active={p.active}
        replay={p.replay}
      />
      <details>
        <Summary>Recorded IQ & SigMF replay</Summary>
        <p className="caption">
          CU8 at 2.4 MSPS · one fixed-frequency capture. Optional SigMF metadata
          supplies center frequency and capture UTC. Replay uses the same
          decoder at 1× or as fast as processing allows.
        </p>
        <IqReplayControls
          label="ADS-B"
          className="adsb-form"
          settings={p.settings}
          active={p.active}
          busy={p.busy}
          replay={p.replay}
          onReplay={p.onReplay}
          onStop={p.onStop}
        />
      </details>
      {error && <p role="alert">{error}</p>}
      <details>
        <Summary>ADS-B diagnostics</Summary>
        <dl className="adsb-fields">
          {stats &&
            Object.entries(stats).map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{formatAdsbNumber(value, 2)}</dd>
              </div>
            ))}
        </dl>
        <p className="caption">
          Source clock: {formatAdsbNumber(now, 3)} s · RF queue: {p.backlog}/12.
          Overload detection stops reception rather than dropping RF samples.
          WebUSB does not expose hardware-overrun counters; discontinuities
          count observable source-clock gaps. Signal and capture power are
          relative dBFS, not calibrated RF power.
        </p>
      </details>
      <button
        className="button secondary"
        disabled={!batch?.aircraft.length}
        onClick={() =>
          download(
            new Blob([JSON.stringify(batch, null, 2)], {
              type: "application/json"
            }),
            "adsb-session.json"
          )
        }
      >
        Export aircraft snapshot
      </button>
      <p className="caption">
        1090ES only; 978 MHz UAT and multilateration are separate protocols.
        Locally decoded reports are unauthenticated and unsuitable for
        navigation or safety decisions.
      </p>
    </CollapsibleSection>
  );
};

import {DmrCapacity} from "./DmrCapacity";
import {DmrVoice} from "./DmrVoice";
import {memo, useEffect, useMemo, useState} from "react";
import {CollapsibleSection} from "./CollapsibleSection";
import {TrackingMap, type MapEntity} from "./TrackingMap";
import {IqReplayControls} from "./IqReplayControls";
import {download} from "../meteor/iq";
import type {IqReplayRequest} from "../recording/replay";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";
import {
  groupFleet,
  eventLabel,
  receiveUTC,
  validateDmr,
  type DmrEvent,
  type DmrOptions,
  type DmrBatch,
  type Observation
} from "../dmr/model";
import {canExport, diagnostic, diagnostics, geojson, pcap} from "../dmr/export";

interface Props {
  receiver: import("../sources/model").ReceiverInfo;
  onAcquire: import("../dmr/discovery").AcquireSurvey;
  fixed: boolean;
  playing: boolean;
  onControls: (controls: import("../dmr/model").DmrControls) => void;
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
const labelKey = "spectrum.dmr.labels.v1";
function readLabels(): Record<string, string> {
  try {
    const labels = JSON.parse(localStorage.getItem(labelKey) ?? "{}");
    return Object.fromEntries(
      Object.entries<string>(labels)
        .filter(
          ([id, name]) =>
            /^\d{1,8}$/.test(id) &&
            typeof name === "string" &&
            name.length <= 64
        )
        .slice(-1024)
    );
  } catch {
    return {};
  }
}
const mhz = (v: number) => (v / 1e6).toFixed(6);
const fmt = (n: number | undefined, suffix: string) =>
  n === undefined ? "—" : n.toFixed(1) + suffix;
const time = (e: DmrEvent, b: DmrBatch) =>
  receiveUTC(b.referenceTime, e.At)?.slice(11) ?? e.At.toFixed(3) + " s";
const channel = (v: Observation) =>
  mhz(v.frequency) +
  " · " +
  (v.slot ? "TS" + v.slot : "TS ?") +
  " · CC " +
  (v.color ?? "—");
const accuracy = (v: Observation) =>
  v.accuracy ??
  (v.radius !== undefined ? "Radius " + fmt(v.radius, " m") : "—");

function Options({settings: {dmr: o}, onApply, busy, active, replay}: Props) {
  const [error, setError] = useState("");
  return (
    <details className="ais-details">
      <summary>
        Decoder settings ·{" "}
        {o.classify ? "automatic recognition" : "classification off"} ·{" "}
        {o.retention} s retention
      </summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const get = (key: string) => Number(data.get(key));
          const receiver =
            data.get("lat") === "" && data.get("lon") === ""
              ? null
              : {
                  lat: data.get("lat") === "" ? NaN : get("lat"),
                  lon: data.get("lon") === "" ? NaN : get("lon")
                };
          const next = {
            ...o,
            receiver,
            network: get("network"),
            groupNetwork: get("groupNetwork"),
            limit: get("limit"),
            stale: get("stale"),
            retention: get("retention"),
            classify: data.has("classify")
          };
          try {
            validateDmr(next);
            setError("");
            await onApply(next);
          } catch (e) {
            setError(String(e));
          }
        }}
      >
        <div className="ais-controls">
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="classify"
              defaultChecked={o.classify}
            />
            Identify applications
          </label>
          <label>
            Mark stale after (s)
            <input
              required
              type="number"
              min="1"
              max="3600"
              name="stale"
              defaultValue={o.stale}
            />
          </label>
          <label>
            Retain for (s)
            <input
              required
              type="number"
              min="1"
              max="86400"
              name="retention"
              defaultValue={o.retention}
            />
          </label>
          <label>
            Records per history
            <input
              required
              type="number"
              min="16"
              max="1024"
              name="limit"
              defaultValue={o.limit}
            />
          </label>
          <label>
            Receiver latitude
            <input
              type="number"
              min="-85"
              max="85"
              step="any"
              name="lat"
              defaultValue={o.receiver?.lat}
            />
          </label>
          <label>
            Receiver longitude
            <input
              type="number"
              min="-180"
              max="180"
              step="any"
              name="lon"
              defaultValue={o.receiver?.lon}
            />
          </label>
          <label>
            Radio network octet
            <input
              type="number"
              min="1"
              max="222"
              name="network"
              placeholder="Unknown"
              defaultValue={o.network || ""}
            />
          </label>
          <label>
            Group network octet
            <input
              type="number"
              min="224"
              max="239"
              name="groupNetwork"
              placeholder="Unknown"
              defaultValue={o.groupNetwork || ""}
            />
          </label>
        </div>
        <p className="caption">
          Only enter known network prefixes for compressed UDP/IP. Leave both
          coordinates blank to hide the receiver. Applying settings clears this
          session.
        </p>
        <div className="ais-toolbar">
          <button className="button" disabled={busy || (active && !!replay)}>
            Apply DMR settings
          </button>
          {error && <span role="alert">{error}</span>}
        </div>
      </form>
    </details>
  );
}

function Layers({e, b}: {e: DmrEvent; b: DmrBatch}) {
  const h = e.Header;
  const t = e.Transport;
  const a = e.App;
  const renderHeader = () => {
    if (h) {
      return (
        <>
          {h.Format} · SAP {h.SAP} {h.Service}
          <br />
          {h.Source} → {h.Group ? "Group " : ""}
          {h.Destination} · {h.Blocks} blocks {h.Detail}{" "}
          {h.Sequence !== undefined && "SSN " + h.Sequence}{" "}
          {h.FSN !== undefined && "FSN " + h.FSN}
        </>
      );
    }
    if (e.Voice) {
      return (
        <>
          Radio {e.Voice.Source} → {e.Voice.Group ? "TG" : "Radio"}{" "}
          {e.Voice.Target}
        </>
      );
    }
    return "—";
  };
  return (
    <div className="dmr-layer" data-testid="dmr-layers">
      <div className="ais-detail-readings">
        <div>
          <span>
            RF burst · {receiveUTC(b.referenceTime, e.At) ?? time(e, b)}
          </span>
          <strong>
            {mhz(e.Frequency ?? b.frequency)} MHz · TS {e.Slot || "?"} · CC{" "}
            {e.Color ?? "—"}
            <br />
            {e.Burst} · sync distance {e.SyncDistance} · {e.Errors} corrected
          </strong>
        </div>
        <div>
          <span>
            {e.Voice && !h ? "Voice" : "DMR data"} ·{" "}
            {e.State === "verified" ? "CRC verified" : eventLabel(e.State)}
          </span>
          <strong>{renderHeader()}</strong>
        </div>
        <div>
          <span>Transport</span>
          <strong>
            {t ? (
              <>
                {t.Kind} {t.ID !== undefined && "· ID " + t.ID}{" "}
                {t.Protocol !== undefined && "· IP protocol " + t.Protocol}
                <br />
                {t.Source ?? "?"}
                {t.SourcePort !== undefined && ":" + t.SourcePort} →{" "}
                {t.Destination ?? "?"}
                {t.DestinationPort !== undefined && ":" + t.DestinationPort}
                <br />
                {t.Compression} {t.Integrity}
              </>
            ) : (
              "—"
            )}
          </strong>
        </div>
        <div>
          <span>Application · {a?.Confidence ?? "—"}</span>
          <strong>
            {a ? (
              <>
                {a.Protocol} {a.Message}
                <br />
                {a.Evidence} {a.Note}
              </>
            ) : (
              "—"
            )}
          </strong>
        </div>
      </div>
      {e.Reason && <p className="caption">{e.Reason}</p>}
      {e.State === "clear" && (
        <p className="caption">
          Voice frames received without a recognized privacy or protection
          indicator.
        </p>
      )}
      <details>
        <summary>Diagnostic fields</summary>
        <pre>{JSON.stringify(diagnostic(e, b.referenceTime), null, 2)}</pre>
      </details>
    </div>
  );
}
const Inspector = memo(function Inspector({b}: {b: DmrBatch}) {
  const [pick, setPick] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState("");
  const events = b.events
    .filter(
      (e) =>
        (all ||
          !["burst", "orphan", "header", "block", "clear"].includes(e.State)) &&
        (!query ||
          [
            e.Burst,
            e.Control && "Capacity Plus " + e.Control.Kind,
            e.State,
            eventLabel(e.State),
            e.Voice?.Source,
            e.Voice?.Target,
            e.Header?.Source,
            e.Header?.Destination,
            e.Header?.Format,
            e.App?.Protocol,
            e.App?.Message,
            e.Transport?.Kind,
            e.Reason
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()))
    )
    .reverse();
  const key = (e: DmrEvent) =>
    [e.At, e.Frequency, e.Slot, e.State, e.Header?.Source].join("-");
  const chosen = events.find((e) => key(e) === pick) ?? events[0];
  return (
    <>
      <div className="ais-toolbar ais-filter">
        <label>
          Filter packets
          <input
            type="search"
            value={query}
            placeholder="Protocol, radio ID, state…"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => setAll(e.target.checked)}
          />
          Include RF bursts
        </label>
        <button
          className="button"
          disabled={pick === null}
          onClick={() => setPick(null)}
        >
          Follow latest
        </button>
      </div>
      {chosen ? (
        <>
          <Layers e={chosen} b={b} />
          <div className="ais-table-scroll">
            <table className="ais-table" data-testid="dmr-events">
              <thead>
                <tr>
                  {[
                    b.referenceTime ? "UTC" : "Elapsed",
                    ...(b.capacity?.following ? ["MHz"] : []),
                    "TS / CC",
                    "Burst",
                    "DMR data",
                    "SAP",
                    "From → To",
                    "State",
                    "Transport",
                    "Application",
                    "Confidence"
                  ].map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {events.map((e) => {
                  const addresses = () => {
                    if (e.Header) {
                      return e.Header.Source + " → " + e.Header.Destination;
                    }
                    if (e.Voice) {
                      return (
                        e.Voice.Source +
                        " → " +
                        (e.Voice.Group ? "TG " : "") +
                        e.Voice.Target
                      );
                    }
                    return "—";
                  };
                  return (
                    <tr
                      key={key(e)}
                      className={chosen === e ? "selected" : ""}
                      onClick={() => setPick(key(e))}
                    >
                      <td>
                        <button className="ais-mmsi">{time(e, b)}</button>
                      </td>
                      {b.capacity?.following && (
                        <td>{mhz(e.Frequency ?? b.frequency)}</td>
                      )}
                      <td>
                        {e.Slot || "?"} / {e.Color ?? "—"}
                      </td>
                      <td>
                        {e.Control
                          ? "Capacity Plus · " + e.Control.Kind
                          : e.Burst}
                      </td>
                      <td>{e.Header?.Format ?? "—"}</td>
                      <td>{e.Header?.SAP ?? "—"}</td>
                      <td>{addresses()}</td>
                      <td title={e.Reason}>
                        {eventLabel(e.State)}
                        {e.Reason && " · See details"}
                      </td>
                      <td>{e.Transport?.Kind ?? "—"}</td>
                      <td>{e.App?.Protocol ?? "—"}</td>
                      <td>{e.App?.Confidence ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="caption">
          No matching packets. Include RF bursts to see headers, partial blocks
          and other channel activity.
        </p>
      )}
    </>
  );
});
const columns = [
  "Fleet device",
  "Protocol",
  "Last seen",
  "Position UTC",
  "Speed",
  "Course",
  "Accuracy / radius",
  "Channel (MHz)",
  "State",
  "Message"
];
function sortValue(o: Observation, index: number, stale: boolean) {
  return [
    o.radio,
    o.protocol,
    o.at,
    o.positionUTC,
    o.speed,
    o.heading,
    accuracy(o),
    channel(o),
    Number(stale),
    o.status
  ].at(index);
}
export default function DmrPanel(p: Props) {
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
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [labels, setLabels] = useState(readLabels);
  function saveLabels(next: Record<string, string>) {
    setLabels(next);
    try {
      localStorage.setItem(labelKey, JSON.stringify(next));
    } catch {
      /* session-only */
    }
  }
  const [sort, setSort] = useState({column: 2, asc: false});
  const [showMap, setMap] = useState(true);
  const [tiles, setTiles] = useState(false);
  const [rings, setRings] = useState(true);
  const [trails, setTrails] = useState(true);
  const [follow, setFollow] = useState(false);
  const [fit, setFit] = useState(0);
  const [epoch, setEpoch] = useState("");
  const fleet = useMemo(
    () =>
      groupFleet(b?.observations ?? [], now, o)
        .filter(({latest: v}) =>
          [v.id, labels[v.id], v.protocol, v.status]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase())
        )
        .sort((x, y) => {
          const a = sortValue(x.latest, sort.column, x.stale);
          const b = sortValue(y.latest, sort.column, y.stale);
          if (a === undefined) {
            return b === undefined ? 0 : 1;
          }
          if (b === undefined) {
            return -1;
          }
          const compareValues = () => {
            if (a < b) {
              return -1;
            }
            if (a > b) {
              return 1;
            }
            return 0;
          };
          return (sort.asc ? 1 : -1) * compareValues();
        }),
    [b, now, o, query, sort, labels]
  );
  const chosen = fleet.find(({latest}) => latest.id === selected)?.latest;
  const entities: MapEntity[] = useMemo(
    () =>
      showMap
        ? fleet.map(({latest: v, trail, stale}) => ({
            ...v,
            label: [labels[v.id], v.id, v.protocol, stale ? "stale" : ""]
              .filter(Boolean)
              .join(" · "),
            color: stale ? "#8995a0" : "#81e4c3",
            shape: v.heading === undefined ? "dot" : "arrow",
            trail: trails ? trail : []
          }))
        : [],
    [fleet, trails, labels, showMap]
  );
  const visible = entities.length > 0;
  useEffect(() => {
    if (visible) {
      setFit((n) => n + 1);
    }
  }, [visible]);
  const haveIP = b?.events.some((e) => canExport(e, b.referenceTime));
  const receiverStatus = () => {
    if (p.active) {
      if (b?.source === "replay") {
        return "Replay";
      }
      return "Receiving";
    }
    return "Stopped";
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
        {b?.capacity?.following
          ? "Monitoring both slots of each mapped repeater in the capture."
          : "Tune the decoder to a 12.5 kHz DMR channel. Both slots are monitored."}{" "}
        Audio is withheld for privacy indications, protection flags and
        unsupported voice formats.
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
        active={p.active}
        playing={p.playing}
        labels={labels}
        onLabels={saveLabels}
        onControls={p.onControls}
      />
      <Options {...p} />
      <details className="ais-details ais-replay">
        <summary>Replay DMR IQ</summary>
        <p className="caption">
          2.4 MSPS CU8. Spectrum DMR recordings restore the channel. Otherwise
          tune it inside the recorded band before replay or the file center is
          used. PCAP requires a capture timestamp.
        </p>
        <div className="ais-controls">
          <label>
            Raw IQ start (optional UTC)
            <input
              placeholder="2026-01-01T00:00:00Z"
              value={epoch}
              onChange={(e) => setEpoch(e.target.value)}
            />
          </label>
        </div>
        <IqReplayControls
          label="DMR"
          className="ais-controls"
          settings={p.settings}
          active={p.active}
          busy={p.busy}
          replay={p.replay}
          onReplay={p.onReplay}
          onStop={p.onStop}
          referenceTime={() => {
            if (
              epoch &&
              (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:|\.\d+)Z$/.test(epoch) ||
                !Number.isFinite(Date.parse(epoch)))
            ) {
              throw Error("Enter an ISO timestamp ending in Z.");
            }
            return epoch || undefined;
          }}
        />
      </details>
      <div className="nfm-heading">
        <h2>
          Fleet <small>{fleet.length} visible</small>
        </h2>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={showMap}
            onChange={(e) => setMap(e.target.checked)}
          />
          Show map
        </label>
      </div>
      {!o.classify && (
        <p className="caption">
          Enable application identification in decoder settings to extract
          positions.
        </p>
      )}
      {showMap && (
        <>
          <div className="ais-toolbar">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={tiles}
                onChange={(e) => setTiles(e.target.checked)}
              />
              OpenStreetMap tiles
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={trails}
                onChange={(e) => setTrails(e.target.checked)}
              />
              Trails
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={rings}
                disabled={!o.receiver}
                onChange={(e) => setRings(e.target.checked)}
              />
              Range rings
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={follow}
                onChange={(e) => setFollow(e.target.checked)}
              />
              Follow selected
            </label>
            <button
              className="button"
              disabled={!entities.length && !o.receiver}
              onClick={() => setFit((n) => n + 1)}
            >
              Fit visible fleet
            </button>
          </div>
          <TrackingMap
            entities={entities}
            receiver={o.receiver}
            selected={chosen?.id ?? null}
            onSelect={setSelected}
            tiles={tiles}
            ringDistances={rings ? [1, 5, 10] : []}
            follow={follow}
            fit={fit}
            label="DMR fleet map"
          />
          <p className="caption">
            Green shows current reports. Gray indicates stale data. Arrows show
            reported direction. Set receiver coordinates above for 1, 5 and 10
            NM rings.
          </p>
        </>
      )}
      <div className="ais-toolbar ais-filter">
        <label>
          Filter fleet
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Radio ID, label or protocol…"
          />
        </label>
      </div>
      <div className="ais-table-scroll">
        <table className="ais-table" data-testid="dmr-fleet">
          <thead>
            <tr>
              {columns.map((c, i) => {
                const sortIndicator = () => {
                  if (sort.column === i) {
                    if (sort.asc) {
                      return " ↑";
                    }
                    return " ↓";
                  }
                  return "";
                };
                return (
                  <th key={c}>
                    <button
                      className="ais-sort"
                      onClick={() =>
                        setSort({
                          column: i,
                          asc: sort.column === i ? !sort.asc : true
                        })
                      }
                    >
                      {c}
                      {sortIndicator()}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {fleet.map(({latest: v, stale}) => {
              const positionState = () => {
                if (stale) {
                  return "Stale";
                }
                if (v.positionUTC || v.elapsedCode !== undefined) {
                  return "Current";
                }
                return "Recent RX";
              };
              return (
                <tr
                  key={v.id}
                  className={v.id === selected ? "selected" : ""}
                  onClick={() => setSelected(v.id)}
                >
                  <td>
                    <button className="ais-mmsi">
                      {labels[v.id] ? labels[v.id] + " · " : ""}
                      {v.id}
                    </button>
                  </td>
                  <td>{v.protocol}</td>
                  <td title={v.receivedUTC}>
                    {Math.max(0, now - v.at).toFixed(1)} s ago
                  </td>
                  <td>{v.positionUTC ?? "—"}</td>
                  <td>{fmt(v.speed, " m/s")}</td>
                  <td>{fmt(v.heading, "°")}</td>
                  <td>{accuracy(v)}</td>
                  <td>{channel(v)}</td>
                  <td>{positionState()} · verified</td>
                  <td>{v.status}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!fleet.length && (
        <p className="caption">
          No matching verified positions. Only confirmed, unprotected reports
          with valid coordinates appear here.
        </p>
      )}
      {chosen && (
        <div key={chosen.id} data-testid="dmr-entity">
          <div className="ais-detail-readings">
            <div>
              <span>
                Radio {chosen.id} · {chosen.protocol}
              </span>
              <strong>
                {chosen.lat.toFixed(6)}, {chosen.lon.toFixed(6)}
              </strong>
            </div>
            <div>
              <span>Altitude</span>
              <strong>{fmt(chosen.altitude, " m")}</strong>
            </div>
            <div>
              <span>Position UTC</span>
              <strong>{chosen.positionUTC ?? "Unavailable"}</strong>
            </div>
            <div>
              <span>Received</span>
              <strong>
                {chosen.receivedUTC ?? chosen.at.toFixed(3) + " s"}
              </strong>
            </div>
          </div>
          <form
            className="ais-toolbar ais-filter"
            onSubmit={(e) => {
              e.preventDefault();
              const next = {...labels};
              const field = new FormData(e.currentTarget).get("label");
              const label = typeof field === "string" ? field.trim() : "";
              if (label) {
                next[chosen.id] = label;
              } else {
                delete next[chosen.id];
              }
              if (Object.keys(next).length > 1024) {
                delete next[Object.keys(next).find((id) => id !== chosen.id)!];
              }
              saveLabels(next);
            }}
          >
            <label>
              Fleet label
              <input
                key={chosen.id + ":" + labels[chosen.id]}
                name="label"
                maxLength={64}
                defaultValue={labels[chosen.id] ?? ""}
                placeholder="Local label for this radio"
              />
            </label>
            <button className="button">Save label</button>
          </form>
        </div>
      )}
      <details className="ais-details" open>
        <summary>
          Protocol inspector · {b?.events.length ?? 0} retained events
        </summary>
        {b ? (
          <Inspector b={b} />
        ) : (
          <p className="caption">
            Start a receiver, replay a recording or try the DMR test signal.
          </p>
        )}
      </details>
      <div className="ais-toolbar">
        <button
          className="button"
          disabled={!b?.events.length}
          onClick={() =>
            b &&
            download(
              new Blob([JSON.stringify(diagnostics(b), null, 2)], {
                type: "application/json"
              }),
              "dmr-diagnostics.json"
            )
          }
        >
          Export diagnostics
        </button>
        <button
          className="button"
          disabled={!haveIP}
          onClick={() => b && download(pcap(b), "dmr.pcap")}
        >
          Export IP PCAP
        </button>
        <button
          className="button"
          disabled={!b?.observations.length}
          onClick={() =>
            b &&
            download(
              new Blob([JSON.stringify(geojson(b.observations, labels))], {
                type: "application/geo+json"
              }),
              "dmr-fleet.geojson"
            )
          }
        >
          Export fleet GeoJSON
        </button>
      </div>
      <p className="caption">
        Exports include all retained records regardless of filters. PCAP
        includes full plaintext IP payloads where the packet and capture time
        are available.
      </p>
    </CollapsibleSection>
  );
}

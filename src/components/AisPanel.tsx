import {own} from "../own";
import {useEffect, useMemo, useState} from "react";
import {CollapsibleSection} from "./CollapsibleSection";
import {TrackingMap, type MapEntity} from "./TrackingMap";
import {distanceBearing} from "../adsb/model";
import {
  AIS_CHANNELS,
  navStatuses,
  validateAis,
  vesselType,
  type AisBatch,
  type AisMessage,
  type AisOptions,
  type Vessel
} from "../ais/model";
import {aisField, aisPosition} from "../ais/tracker";
import {aisNmea} from "../ais/parse";
import {generatedReceiver} from "../sources/provenance";
import {download} from "../meteor/iq";
import type {IqReplayRequest} from "../recording/replay";
import {IqReplayControls} from "./IqReplayControls";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";

interface Props {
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
const number = (value: number | null | undefined, digits = 1) =>
  value == null
    ? "—"
    : value.toLocaleString(undefined, {maximumFractionDigits: digits});
export default function AisPanel(p: Props) {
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
  const [draft, setDraft] = useState(o);
  const [lat, setLat] = useState(o.receiver?.lat.toString() ?? "");
  const [lon, setLon] = useState(o.receiver?.lon.toString() ?? "");
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [kind, setKind] = useState("all");
  const [sort, setSort] = useState("last");
  const [descending, setDescending] = useState(true);
  const [tiles, setTiles] = useState(true);
  const [rings, setRings] = useState(true);
  const [follow, setFollow] = useState(false);
  const [fit, setFit] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState<AisMessage | null>(null);
  useEffect(() => {
    setDraft(o);
    setLat(o.receiver?.lat.toString() ?? "");
    setLon(o.receiver?.lon.toString() ?? "");
  }, [o]);
  useEffect(() => {
    if (!b) {
      setSelected(null);
      setMessage(null);
    }
  }, [!!b]);
  const field = <K extends keyof import("../ais/model").AisFields>(
    v: Vessel,
    k: K
  ) => aisField(v, k, now, o);
  const location = (v: Vessel) => aisPosition(v, now, o);
  const distance = (v: Vessel) =>
    o.receiver && location(v)
      ? distanceBearing(o.receiver, location(v)!)
      : null;
  const rows = useMemo(() => {
    const search = filter.toLowerCase().trim();
    const vessels = (b?.vessels ?? []).filter(
      (v) =>
        now - v.lastSeen <= o.expireSeconds &&
        (kind === "all" || v.kind === kind) &&
        (!search ||
          `${v.mmsi} ${field(v, "name") ?? ""} ${field(v, "callsign") ?? ""} ${field(v, "destination") ?? ""}`
            .toLowerCase()
            .includes(search))
    );
    const value = (v: Vessel): number | string | undefined => {
      if (sort === "name") {
        return field(v, "name") ?? undefined;
      }
      if (sort === "type") {
        return v.kind === "ship" ? vesselType(field(v, "shipType")) : v.kind;
      }
      if (sort === "speed") {
        return field(v, "sog") ?? undefined;
      }
      if (sort === "course") {
        return field(v, "cog") ?? undefined;
      }
      if (sort === "distance") {
        return distance(v)?.distance;
      }
      if (sort === "mmsi") {
        return v.mmsi;
      }
      return v.lastSeen;
    };
    return vessels.sort((a, b) => {
      const x = value(a);
      const y = value(b);
      if (x === undefined) {
        return y === undefined ? 0 : 1;
      }
      if (y === undefined) {
        return -1;
      }
      return (
        (typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y))) * (descending ? -1 : 1) ||
        a.mmsi.localeCompare(b.mmsi)
      );
    });
  }, [b, filter, kind, sort, descending, o, now]);
  const entities: MapEntity[] = rows.flatMap((v) => {
    const position = location(v);
    if (!position) {
      return [];
    }
    const heading = field(v, "heading") ?? field(v, "cog") ?? undefined;
    const markerColor = () => {
      if (v.kind === "ship") {
        return "#91e5c0";
      }
      if (v.kind === "base") {
        return "#e7bb7e";
      }
      if (v.kind === "aid") {
        return "#b79aee";
      }
      return "#87c6ee";
    };
    const markerShape = () => {
      if (v.kind === "base") {
        return "base";
      }
      if (v.kind === "aid") {
        return "aid";
      }
      if (v.kind === "sar") {
        return "plane";
      }
      if (v.kind === "unknown") {
        return "dot";
      }
      return "ship";
    };
    return [
      {
        ...position,
        id: v.mmsi,
        label: `${field(v, "name") ?? v.mmsi} · ${v.kind} · ${number(field(v, "sog"))} kn`,
        heading,
        color: markerColor(),
        shape: markerShape(),
        trail: v.trail.filter((t) => now - t.at <= o.historySeconds)
      }
    ];
  });
  const currentVessels =
    b?.vessels.filter((v) => now - v.lastSeen <= o.expireSeconds) ?? [];
  const vessel = currentVessels.find((v) => v.mmsi === selected);
  const readOnly = p.busy || (p.active && b?.source === "replay");
  function exportMessages(nmea: boolean) {
    if (!b) {
      return;
    }
    const text = nmea
      ? b.messages.flatMap((m, i) => aisNmea(m, i)).join("\r\n") + "\r\n"
      : JSON.stringify(
          {receiver: "Spectrum AIS", version: 1, options: o, ...b},
          null,
          2
        );
    download(
      new Blob([text], {type: nmea ? "text/plain" : "application/json"}),
      nmea ? "ais-messages.nmea" : "ais-reception.json"
    );
  }
  const summaryColumns = [
    ["mmsi", "MMSI"],
    ["name", "Vessel name"],
    ["type", "Type"],
    ["speed", "Speed"],
    ["course", "Course"],
    ["", "Navigation"],
    ["", "Destination"],
    ["distance", "Distance"],
    ["", "Bearing"],
    ["last", "Last seen"]
  ];
  const accuracyLabel = () => {
    if (!vessel) {
      return "—";
    }
    if (field(vessel, "accuracy") == null) {
      return "—";
    }
    if (field(vessel, "accuracy")) {
      return "≤10 m reported";
    }
    return ">10 m reported";
  };
  const raimLabel = () => {
    if (!vessel) {
      return "—";
    }
    if (field(vessel, "raim") == null) {
      return "—";
    }
    if (field(vessel, "raim")) {
      return "In use";
    }
    return "Not in use";
  };
  return (
    <CollapsibleSection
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
            {currentVessels.filter((v) => location(v)).length}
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
            {number(b?.stats.processingMs, 0)} ms / {number(b?.seconds ?? 0, 2)}{" "}
            s
          </strong>
        </div>
      </div>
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
            checked={rings}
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
          Follow selected vessel
        </label>
        <button className="button" onClick={() => setFit(fit + 1)}>
          Fit visible vessels
        </button>
      </div>
      <TrackingMap
        entities={entities}
        receiver={o.receiver}
        selected={selected}
        onSelect={setSelected}
        tiles={tiles}
        ringDistances={rings ? [o.rangeNm / 4, o.rangeNm / 2, o.rangeNm] : []}
        follow={follow}
        fit={fit}
        label="Vessel map"
      />
      <div className="ais-toolbar ais-filter">
        <label>
          Filter vessels
          <input
            aria-label="Filter AIS vessels"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="MMSI, name, callsign or destination"
          />
        </label>
        <label>
          Entity
          <select
            aria-label="AIS entity filter"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="all">All entities</option>
            <option value="ship">Ships</option>
            <option value="base">Base stations</option>
            <option value="aid">Navigation aids</option>
            <option value="sar">SAR aircraft</option>
            <option value="unknown">Unknown</option>
          </select>
        </label>
      </div>
      <div className="ais-table-scroll">
        <table className="ais-table" data-testid="ais-vessels">
          <thead>
            <tr>
              {summaryColumns.map(([key, label]) => {
                const sortIndicator = () => {
                  if (sort === key) {
                    if (descending) {
                      return " ↓";
                    }
                    return " ↑";
                  }
                  return "";
                };
                return (
                  <th key={label}>
                    {key ? (
                      <button
                        className="ais-sort"
                        onClick={() => {
                          if (sort === key) {
                            setDescending(!descending);
                          } else {
                            setSort(key);
                            setDescending(key === "last");
                          }
                        }}
                      >
                        {label}
                        {sortIndicator()}
                      </button>
                    ) : (
                      label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => {
              const dist = distance(v);
              const status = field(v, "navStatus");
              const pos = location(v);
              const stationType = () => {
                if (v.kind === "ship") {
                  return vesselType(field(v, "shipType"));
                }
                if (v.kind === "base") {
                  return "Base station";
                }
                if (v.kind === "aid") {
                  return "Navigation aid";
                }
                if (v.kind === "sar") {
                  return "SAR aircraft";
                }
                return "Unknown";
              };
              return (
                <tr
                  key={v.mmsi}
                  data-mmsi={v.mmsi}
                  className={v.mmsi === selected ? "selected" : ""}
                  onClick={() => setSelected(v.mmsi)}
                >
                  <td>
                    <button
                      className="ais-mmsi"
                      onClick={() => setSelected(v.mmsi)}
                    >
                      {v.mmsi}
                    </button>
                    {!pos && (
                      <small className="ais-no-position">
                        No current position
                      </small>
                    )}
                  </td>
                  <td>{field(v, "name") ?? "—"}</td>
                  <td>{stationType()}</td>
                  <td>
                    {number(field(v, "sog"))}
                    {field(v, "speedOverRange") ? "+" : ""} kn
                  </td>
                  <td>{number(field(v, "cog"))}°</td>
                  <td>
                    {status == null
                      ? "—"
                      : (navStatuses.at(status) ?? `Status ${status}`)}
                  </td>
                  <td>{field(v, "destination") ?? "—"}</td>
                  <td>{dist ? `${number(dist.distance)} NM` : "—"}</td>
                  <td>{dist ? `${number(dist.bearing, 0)}°` : "—"}</td>
                  <td>{number(Math.max(0, now - v.lastSeen), 0)} s</td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={10}>
                  No matching vessels. Reception depends on AIS transmitters
                  within VHF radio range.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="caption">
        {rows.length} shown · latest {o.positionSeconds} s positions ·{" "}
        {o.staticSeconds / 3600} h static-field freshness · up to 512 entities
        and 256 trail points each. Stale fields appear as —.
      </p>
      {vessel && (
        <details className="ais-details" open>
          <summary>Selected · {field(vessel, "name") ?? vessel.mmsi}</summary>
          <div className="ais-detail-readings">
            {Object.entries({
              MMSI: vessel.mmsi,
              Kind: vessel.kind,
              Callsign: field(vessel, "callsign") ?? "—",
              IMO: field(vessel, "imo") ?? "—",
              Position: location(vessel)
                ? `${location(vessel)!.lat.toFixed(6)}, ${location(vessel)!.lon.toFixed(6)}`
                : "No current position",
              Heading: field(vessel, "heading") ?? "—",
              "Rate of turn":
                field(vessel, "rot") ?? field(vessel, "rotIndicator") ?? "—",
              Dimensions: field(vessel, "dimensions")
                ? JSON.stringify(field(vessel, "dimensions"))
                : "—",
              ETA: field(vessel, "eta")
                ? JSON.stringify(field(vessel, "eta"))
                : "—",
              "Position accuracy": accuracyLabel(),
              RAIM: raimLabel(),
              Channel: vessel.channel,
              "Signal (filtered IQ)": `${number(vessel.signalDbfs)} dBFS`,
              Messages: vessel.messages,
              "First / last seen": `${vessel.firstSeen.toFixed(3)} / ${vessel.lastSeen.toFixed(3)} s`
            }).map(([key, value]) => (
              <div key={key}>
                <span>{key}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <p className="caption">
            Field reception times are retained in the JSON export. Missing,
            unavailable and expired values are not filled from external
            databases.
          </p>
          <div className="ais-toolbar">
            {vessel.recent
              .slice()
              .reverse()
              .map((m, i) => (
                <button
                  className="button"
                  key={`${m.sample}:${i}`}
                  onClick={() => setMessage(m)}
                >
                  Type {m.type} · {m.seconds.toFixed(3)} s
                </button>
              ))}
          </div>
        </details>
      )}
      <details className="ais-details">
        <summary>Receiver location and tracking settings</summary>
        <div className="ais-controls">
          <label>
            AIS channels
            <select
              aria-label="AIS channels"
              value={draft.channels}
              disabled={readOnly}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  channels: e.target.value as AisOptions["channels"]
                })
              }
            >
              <option value="both">AIS 1 + AIS 2</option>
              <option value="A">AIS 1 only · 161.975 MHz</option>
              <option value="B">AIS 2 only · 162.025 MHz</option>
            </select>
          </label>
          <label>
            Receiver latitude
            <input
              aria-label="AIS receiver latitude"
              type="number"
              step="any"
              min={-85}
              max={85}
              value={lat}
              disabled={readOnly}
              onChange={(e) => setLat(e.target.value)}
            />
          </label>
          <label>
            Receiver longitude
            <input
              aria-label="AIS receiver longitude"
              type="number"
              step="any"
              min={-180}
              max={180}
              value={lon}
              disabled={readOnly}
              onChange={(e) => setLon(e.target.value)}
            />
          </label>
          {(
            [
              ["rangeNm", "Outer range ring (NM)", 1, 200],
              ["expireSeconds", "Expire vessels after (s)", 60, 86400],
              ["positionSeconds", "Position freshness (s)", 10, 3600],
              ["staticSeconds", "Static-field freshness (s)", 60, 86400],
              ["historySeconds", "Trail retention (s)", 60, 86400]
            ] as const
          ).map(([key, label, min, max]) => (
            <label key={key}>
              {label}
              <input
                aria-label={`AIS ${label}`}
                type="number"
                min={min}
                max={max}
                value={own(draft, key)}
                disabled={readOnly}
                onChange={(e) =>
                  setDraft({...draft, [key]: Number(e.target.value)})
                }
              />
            </label>
          ))}
        </div>
        <button
          className="button"
          disabled={readOnly}
          onClick={async () => {
            setError("");
            try {
              if ((lat === "") !== (lon === "")) {
                throw Error("Enter both receiver coordinates, or clear both.");
              }
              const next = {
                ...draft,
                receiver:
                  lat === "" ? null : {lat: Number(lat), lon: Number(lon)}
              };
              validateAis(next);
              await p.onApply(next);
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            }
          }}
        >
          {p.active ? "Apply & restart AIS" : "Save AIS settings"}
        </button>
        <p className="caption">
          Location is optional and entered manually. It affects distance,
          bearing and map rings; RF decoding never depends on it. Changing
          decoder settings restarts the AIS session.
        </p>
      </details>
      <details className="ais-details" data-testid="ais-diagnostics">
        <summary>Receiver diagnostics</summary>
        <div className="ais-table-scroll">
          <table className="ais-table">
            <thead>
              <tr>
                <th>Channel</th>
                <th>Valid frames</th>
                <th>FCS rejects*</th>
                <th>Training*</th>
                <th>Flags*</th>
                <th>Stuffing failures*</th>
                <th>Framing failures*</th>
                <th>Last valid offset</th>
              </tr>
            </thead>
            <tbody>
              {b?.stats.channels.map((c) => (
                <tr key={c.channel}>
                  <td>
                    AIS {c.channel === "A" ? 1 : 2} ·{" "}
                    {AIS_CHANNELS[c.channel] / 1e6} MHz
                  </td>
                  <td>{c.valid}</td>
                  <td>{c.rejectedFcs}</td>
                  <td>{c.preambles}</td>
                  <td>{c.flags}</td>
                  <td>{c.stuffingFailures}</td>
                  <td>{c.framingFailures}</td>
                  <td>{number(c.frequencyOffsetHz, 0)} Hz</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="caption">
          * Counts are symbol-phase hypotheses, including noise, not a physical
          packet error rate. Only valid FCS frames reach parsing. Offset and
          signal level are relative to filtered IQ, not calibrated RF power.
        </p>
        <p className="caption">
          Messages by type:{" "}
          {Object.entries(b?.stats.byType ?? {})
            .map(([type, count]) => `${type}: ${count}`)
            .join(" · ") || "None"}
          <br />
          Stream discontinuities: {b?.stats.discontinuities ?? 0} · output
          drops: {b?.stats.dropped ?? 0} · malformed messages:{" "}
          {b?.stats.malformed ?? 0} · expired/evicted entities:{" "}
          {b?.stats.evicted ?? 0} · worker backlog: {p.backlog}
          <br />
          Input: {Number(b?.input.sampleRate ?? p.settings.sampleRate) /
            1e6}{" "}
          MSPS · common decimation {b?.stats.decimation ?? "—"}×
        </p>
      </details>
      <details className="ais-details">
        <summary>
          Raw messages · last {b?.messages.length ?? 0} / 128 retained
        </summary>
        <div className="ais-table-scroll">
          <table className="ais-table" data-testid="ais-messages">
            <thead>
              <tr>
                <th>Time</th>
                <th>Channel</th>
                <th>MMSI</th>
                <th>Type</th>
                <th>Signal</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {b?.messages
                .slice()
                .reverse()
                .map((m, i) => {
                  const messageStatus = () => {
                    if (m.valid) {
                      if (m.supported) {
                        return "Parsed · FCS valid";
                      }
                      return "Raw · FCS valid";
                    }
                    return "Malformed · FCS valid";
                  };
                  return (
                    <tr
                      key={`${m.channel}:${m.sample}:${i}`}
                      onClick={() => setMessage(m)}
                    >
                      <td>
                        <button
                          className="ais-mmsi"
                          onClick={() => setMessage(m)}
                        >
                          {m.seconds.toFixed(3)} s
                        </button>
                      </td>
                      <td>{m.channel}</td>
                      <td>{m.mmsi}</td>
                      <td>
                        {m.type} · {m.description}
                      </td>
                      <td>{number(m.signalDbfs)} dBFS</td>
                      <td>{messageStatus()}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </details>
      {message && (
        <details
          className="ais-details ais-message"
          open
          data-testid="ais-message-inspector"
        >
          <summary>
            Message · type {message.type} · MMSI {message.mmsi} ·{" "}
            {message.channel}
          </summary>
          <p className="caption">
            Sample {message.sample.toLocaleString()} ·{" "}
            {message.seconds.toFixed(9)} s into stream
            {b?.referenceTime
              ? ` · ${new Date(Date.parse(b.referenceTime) + message.seconds * 1000).toISOString()}`
              : ""}{" "}
            · {message.bits} payload bits · FCS {message.fcsHex} valid.
            Timestamp is the observed decoder-end sample, including filter
            latency.
          </p>
          <h3>Raw payload hex</h3>
          <pre>{message.hex.match(/.{1,2}/g)?.join(" ")}</pre>
          <details>
            <summary>Raw payload bits</summary>
            <pre>
              {message.hex
                .match(/../g)
                ?.map((x) => parseInt(x, 16).toString(2).padStart(8, "0"))
                .join("")}
            </pre>
          </details>
          <h3>Parsed fields</h3>
          <pre>{JSON.stringify(message.data, null, 2)}</pre>
          {message.warnings.length > 0 && (
            <p className="caption">{message.warnings.join(" · ")}</p>
          )}
          <h3>NMEA VDM</h3>
          <pre>{aisNmea(message).join("\n")}</pre>
        </details>
      )}
      <div className="ais-toolbar">
        <button
          className="button"
          disabled={!b?.messages.length}
          onClick={() => exportMessages(false)}
        >
          Export AIS JSON
        </button>
        <button
          className="button"
          disabled={!b?.messages.length}
          onClick={() => exportMessages(true)}
        >
          Export AIS NMEA
        </button>
      </div>
      <details className="ais-details ais-replay">
        <summary>Replay AIS IQ</summary>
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
}

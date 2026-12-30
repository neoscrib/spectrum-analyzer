import {useEffect, useState} from "react";
import {GpsPositionActions} from "./GpsPositionActions";
import {CollapsibleSection} from "./CollapsibleSection";
import {
  GPS_BANDWIDTH,
  gpsFrequency,
  gpsDefaults,
  l2Defaults,
  validateGps,
  type GpsBatch,
  type GpsOptions,
  type GpsPeak
} from "../gps/model";
import type {Settings} from "../model";
import type {IqReplayRequest} from "../recording/replay";
import {IqReplayControls} from "./IqReplayControls";
import type {ReplayState} from "../radio";
import type {GpsDiagnostics} from "../gps/diagnostics";
import {generatedReceiver} from "../sources/provenance";

function Correlation({
  peak,
  period,
  rate
}: {
  peak: GpsPeak;
  period: number;
  rate: number;
}) {
  const top = Math.max(peak.threshold * 1.2, ...peak.correlation, 1);
  const x = (value: number) => 42 + (value / period) * 610;
  const y = (value: number) => 151 - (Math.min(top, value) / top) * 125;
  return (
    <div className="gps-correlation" data-testid="gps-correlation">
      <svg
        viewBox="0 0 680 185"
        role="img"
        aria-label={`Measured PRN ${peak.prn} code-phase correlation; threshold ${peak.threshold.toFixed(2)}`}
      >
        <path d="M42 20V151H652" stroke="#40535d" fill="none" />
        <path
          d={`M42 ${y(peak.threshold)}H652`}
          stroke="#e7bb7e"
          strokeDasharray="5 4"
        />
        <polyline
          points={peak.correlation
            .map(
              (value, i) =>
                `${42 + (i / Math.max(1, peak.correlation.length - 1)) * 610},${y(value)}`
            )
            .join(" ")}
          fill="none"
          stroke={peak.accepted ? "#91e5c0" : "#a2b3c0"}
          strokeWidth="1.4"
        />
        <path
          d={`M${x(peak.codeDelayChips)} 24V151`}
          stroke="#8ea9ed"
          strokeDasharray="2 4"
        />
        <g fill="#8fa1af" fontSize="10">
          <text x="3" y="28">
            {top.toFixed(1)}×
          </text>
          <text x="20" y="154">
            0
          </text>
          <text x="40" y="170">
            0
          </text>
          <text x="317" y="170">
            Code delay ({period === 20460 ? "slots" : "chips"})
          </text>
          <text x="624" y="170">
            {period}
          </text>
        </g>
      </svg>
      <p className="caption">
        PRN {peak.prn} · {(peak.sample / rate).toFixed(3)} s ·{" "}
        {peak.dopplerHz.toFixed(1)} Hz · peak/noise {peak.metric.toFixed(2)}× ·
        threshold {peak.threshold.toFixed(2)}× · peak/secondary{" "}
        {peak.secondaryRatio.toFixed(2)}× · delay{" "}
        {peak.codeDelayChips.toFixed(3)} {period === 20460 ? "slots" : "chips"}.{" "}
        {peak.accepted
          ? "Passed search and an independent fresh dwell. Tracking validates lock."
          : "Detection rejected."}
      </p>
    </div>
  );
}
function Sky({batch}: {batch: GpsBatch}) {
  return (
    <svg
      className="skyplot"
      viewBox="0 0 200 200"
      role="img"
      aria-label="Sky plot computed from decoded broadcast ephemeris and the SDR position"
    >
      <g fill="none" stroke="#29404c">
        <circle cx="100" cy="100" r="80" />
        <circle cx="100" cy="100" r="53" strokeDasharray="2 4" />
        <circle cx="100" cy="100" r="26" strokeDasharray="2 4" />
        <path d="M20 100h160M100 20v160" />
      </g>
      <g fill="#84929f" fontSize="10" textAnchor="middle">
        <text x="100" y="12">
          N
        </text>
        <text x="100" y="196">
          S
        </text>
        <text x="190" y="104">
          E
        </text>
        <text x="9" y="104">
          W
        </text>
      </g>
      {batch.fix?.satellites.map((sat) => {
        const radius = ((90 - sat.elevationDeg) / 90) * 80;
        const az = (sat.azimuthDeg * Math.PI) / 180;
        const x = 100 + radius * Math.sin(az);
        const y = 100 - radius * Math.cos(az);
        return (
          <g key={sat.prn}>
            <circle cx={x} cy={y} r="4" fill="#91e5c0" />
            <text x={x + 6} y={y - 5} fill="#cadbd3" fontSize="9">
              G{sat.prn.toString().padStart(2, "0")}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
function LossDiagnostics({diagnostics}: {diagnostics: GpsDiagnostics}) {
  const status = diagnostics.status;
  const [interval, setIntervalMs] = useState(diagnostics.intervalMs);
  function download(rolling: boolean) {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(diagnostics.report(rolling))], {
        type: "application/json"
      })
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = rolling ? "gps-rolling.json" : "gps-lock-loss.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  const captureLabel = () => {
    if (status.phase === "collecting") {
      return `Capturing ${status.remainingSeconds.toFixed(1)} s more`;
    }
    if (status.phase === "partial") {
      return "Stopped before the end of capture";
    }
    return "Capture ready";
  };
  return (
    <details className="gps-loss">
      <summary>
        Tracking loss diagnostics ·{" "}
        {status.count
          ? `${status.count} captured · ${status.phase}`
          : "Waiting for a group loss"}
      </summary>
      <p className="caption">
        Two or more previously confirmed PRNs losing lock within the selected
        window trigger a capture. Each capture includes 10 seconds before the
        first failed lock check and 5 seconds after loss when available. A
        receiver restart clears the capture.
      </p>
      <div className="gps-controls">
        <label>
          Loss window
          <select
            value={interval}
            onChange={(e) => {
              const ms = Number(e.target.value);
              diagnostics.intervalMs = ms;
              setIntervalMs(ms);
            }}
          >
            {[50, 100, 250, 500, 1000, 2000].map((ms) => (
              <option key={ms} value={ms}>
                {ms} ms
              </option>
            ))}
          </select>
        </label>
        <button
          className="button"
          disabled={!status.count}
          onClick={() => download(false)}
        >
          Export latest loss JSON
        </button>
        <button
          className="button"
          disabled={!status.available}
          onClick={() => download(true)}
        >
          Export rolling log
        </button>
      </div>
      {status.count > 0 && (
        <p className="caption" role="status">
          Latest group at {status.triggerSeconds?.toFixed(3)} s ·{" "}
          {status.prns.map((p) => "G" + p).join(", ")} · {captureLabel()}.
          {status.clockExcessMs !== undefined && (
            <>
              {" "}
              GPS time advanced {Math.abs(status.clockExcessMs).toFixed(
                2
              )} ms {status.clockExcessMs >= 0 ? "more" : "less"} than the
              sample clock across reacquisition.
            </>
          )}
        </p>
      )}
      <p className="caption">
        Stream resets count sample index mismatches. A device or USB gap can
        leave those indices continuous. Keep receiving after a loss to compare
        decoded GPS time after reacquisition. Exports include timing and signal
        measurements, without raw IQ or position fixes.
      </p>
    </details>
  );
}

export default function GpsPanel({
  diagnostics,
  batch,
  settings,
  active,
  busy,
  replay,
  onApply,
  onReplay,
  onStop
}: {
  batch: GpsBatch | null;
  diagnostics?: GpsDiagnostics;
  settings: Settings;
  active: boolean;
  busy: boolean;
  replay: ReplayState | null;
  onApply: (options: GpsOptions) => Promise<unknown>;
  onReplay: (request: IqReplayRequest) => Promise<void>;
  onStop: () => Promise<void>;
}) {
  const l2 = settings.gps.signal === "l2c";
  const name = l2 ? "GPS L2C" : "GPS L1 C/A";
  const formatPrns = (o: GpsOptions) =>
    o.prns.length === 32 && o.prns.every((n, i) => n === i + 1)
      ? "all"
      : o.prns.join(", ");
  const [draft, setDraft] = useState(settings.gps);
  const [prns, setPrns] = useState(formatPrns(settings.gps));
  const [error, setError] = useState("");
  const [inspectPrn, setInspectPrn] = useState<number>();
  const [frameKey, setFrameKey] = useState("");
  useEffect(() => {
    setDraft(settings.gps);
    setPrns(formatPrns(settings.gps));
  }, [settings.gps]);
  const results = batch?.acquisition.results ?? [];
  const channels = batch?.channels ?? [];
  const inspected =
    results.find((p) => p.prn === inspectPrn) ??
    results.find((p) => channels.some((c) => c.prn === p.prn)) ??
    results.find((p) => p.accepted) ??
    results[0];
  const rows = [
    ...new Set([
      ...results.map((p) => p.prn),
      ...channels.map((c) => c.prn),
      ...(batch?.acquisition.prn ? [batch.acquisition.prn] : [])
    ])
  ].sort((a, b) => a - b);
  const frames = [...(batch?.subframes ?? [])].reverse();
  const frame =
    frames.find((f) => `${f.prn}:${f.startSample}` === frameKey) ?? frames[0];
  const fix = batch?.fix;
  const generated = batch?.source === "test";
  const generator = generatedReceiver(batch?.input?.metadata);
  const seconds = batch ? batch.sample / batch.sampleRate : 0;
  const readOnly = busy || (active && batch?.source === "replay");
  function exportData() {
    if (!batch) {
      return;
    }
    const blob = new Blob(
      [
        JSON.stringify(
          {
            receiver: "Spectrum " + name,
            version: 1,
            options: settings.gps,
            ...batch
          },
          null,
          2
        )
      ],
      {type: "application/json"}
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "gps-reception.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  const positionLabel = () => {
    if (fix) {
      if (active) {
        return "SDR position fix";
      }
      return "Last SDR position fix";
    }
    return "No position fix";
  };
  const renderSignalInfo = () => {
    if (generator) {
      return `${generator}; not received satellite RF.`;
    }
    if (l2) {
      return "PRN 1 at +1,250 Hz, CM and CL with noise, CNAV default pages and a two-second outage every 40 seconds. No position data.";
    }
    return (
      <>
        PRN 1 at +1,250 Hz, with noise and a 2-second outage every 10 seconds.
        This acquisition/tracking fixture contains no valid navigation message
        or position.
      </>
    );
  };
  const receiverState = () => {
    if (active) {
      if (batch?.source === "replay") {
        return "Replaying IQ";
      }
      return "Processing IQ";
    }
    return "Stopped · last processed data";
  };
  const renderAcquisition = () => {
    if (!batch) {
      return null;
    }
    if (batch.acquisition.prn) {
      return (
        <>
          PRN {batch.acquisition.prn} ·{" "}
          {batch.acquisition.verifying
            ? "Checking an independent fresh dwell"
            : `carrier bin ${Math.min(batch.acquisition.bin, batch.acquisition.bins)} / ${batch.acquisition.bins}`}
        </>
      );
    }
    if (batch.acquisition.capacityReached) {
      return "Tracking channel capacity reached";
    }
    return "Waiting for samples or all selected PRNs are being tracked";
  };
  const acquisitionMode = () => {
    if (batch?.runtime?.acquisitionMode === "worker") {
      return " · Dedicated acquisition worker";
    }
    if (batch?.runtime?.acquisitionMode === "fallback") {
      return " · Single-worker fallback";
    }
    return " · Fixed replay schedule";
  };
  const renderNavigation = () => {
    if (frame) {
      return (
        <>
          <label>
            {l2 ? "Inspect CNAV message" : "Inspect subframe"}
            <select
              aria-label="GPS navigation subframe"
              value={`${frame.prn}:${frame.startSample}`}
              onChange={(e) => setFrameKey(e.target.value)}
            >
              {frames.map((f) => (
                <option
                  key={`${f.prn}:${f.startSample}`}
                  value={`${f.prn}:${f.startSample}`}
                >
                  G{f.prn} · {l2 ? "MT" : "SF"} {f.id} · TOW {f.tow} · sample{" "}
                  {f.startSample.toFixed(3)}
                </option>
              ))}
            </select>
          </label>
          <p className="caption">
            {l2 ? "CRC-24Q passed." : "All 10 word parities passed."} Carrier
            polarity {frame.polarity > 0 ? "normal" : "inverted"}.{" "}
            {frame.alert ? "Broadcast alert flag set." : ""}
          </p>
          {l2 && <p className="caption">Decoded CNAV bits · 300</p>}
          <pre>{frame.bits}</pre>
          {frame.cnav ? (
            <>
              <p className="caption">Received CM symbols · 600</p>
              <pre>{frame.cnav.symbols}</pre>
            </>
          ) : (
            <>
              <p className="caption">
                Uncomplemented data words (24 bits each)
              </p>
              <pre>
                {frame.data
                  .map((word) =>
                    word.toString(16).toUpperCase().padStart(6, "0")
                  )
                  .join(" ")}
              </pre>
            </>
          )}
        </>
      );
    }
    if (l2) {
      return (
        <p className="caption">
          Waiting for a complete 12-second CNAV message. A standalone fix needs
          matching orbit and clock messages on at least four healthy satellites.
        </p>
      );
    }
    return (
      <p className="caption">
        No validated navigation subframe yet. A full subframe takes six seconds;
        a cold-start ephemeris set commonly needs 30 seconds or more.
      </p>
    );
  };
  return (
    <CollapsibleSection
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
      <div className="gps-controls">
        <label>
          GPS signal
          <select
            aria-label="GPS signal"
            value={settings.gps.signal}
            disabled={readOnly || (active && !!replay)}
            onChange={async (e) => {
              const choice = e.target.value;
              let options;
              if (settings.gpsAlternate?.signal === choice) {
                options = settings.gpsAlternate;
              } else if (choice === "l2c") {
                options = l2Defaults;
              } else {
                options = gpsDefaults;
              }
              try {
                await onApply(options);
              } catch (e) {
                setError(String(e));
              }
            }}
          >
            <option value="l1">GPS L1 C/A · 1575.420 MHz</option>
            <option value="l2c">GPS L2C · 1227.600 MHz</option>
          </select>
        </label>
        <p className="caption">
          {l2
            ? "CM acquisition · CL pilot · CNAV. Search takes longer on L2C."
            : "C/A acquisition · LNAV."}{" "}
          Changing bands retunes the receiver and clears the current fix.
        </p>
      </div>
      <p className="caption">
        GPS signals normally sit below the noise floor. Use a suitable{" "}
        {l2 ? "L2" : "L1"} antenna with a clear sky view. Power an active
        antenna externally. Spectrum leaves antenna power off.
      </p>
      {generated && (
        <p className="p25-test-note">
          GENERATED RF TEST · {renderSignalInfo()}
        </p>
      )}
      <div className="gps-controls">
        <label>
          PRNs (all 1–32 or comma separated)
          <input
            aria-label="GPS PRNs"
            value={prns}
            onChange={(e) => setPrns(e.target.value)}
            disabled={readOnly}
            placeholder="all, or 1, 11, 12"
          />
        </label>
        <label>
          Doppler search ± Hz
          <input
            aria-label="GPS Doppler range"
            type="number"
            min={500}
            max={100000}
            step={500}
            value={draft.dopplerMaxHz}
            disabled={readOnly}
            onChange={(e) =>
              setDraft({...draft, dopplerMaxHz: Number(e.target.value)})
            }
          />
        </label>
        <label>
          Search step
          <select
            aria-label="GPS Doppler step"
            value={draft.dopplerStepHz}
            disabled={readOnly}
            onChange={(e) =>
              setDraft({...draft, dopplerStepHz: Number(e.target.value)})
            }
          >
            {(l2 ? [12.5, 25] : [125, 250, 500])
              .filter((n) => n <= 500 / draft.coherentMs)
              .map((n) => (
                <option value={n} key={n}>
                  {n} Hz
                </option>
              ))}
          </select>
        </label>
        <label>
          Sensitivity
          <select
            aria-label="GPS sensitivity"
            value={draft.noncoherent}
            disabled={readOnly}
            onChange={(e) =>
              setDraft({...draft, noncoherent: Number(e.target.value)})
            }
          >
            {(l2
              ? [
                  [1, "Fast"],
                  [2, "Balanced"],
                  [4, "Weak signals"]
                ]
              : [
                  [4, "Fast"],
                  [8, "Moderate"],
                  [16, "Balanced"],
                  [32, "Weak signals"],
                  [64, "Deep search"]
                ]
            ).map(([n, name]) => (
              <option value={n} key={n}>
                {name} · {n} {n === 1 ? "dwell" : "noncoherent dwells"}
              </option>
            ))}
          </select>
        </label>
      </div>
      <details className="gps-advanced">
        <summary>Advanced acquisition</summary>
        <div className="gps-controls">
          <label>
            Search frequency bias (Hz)
            <input
              type="number"
              aria-label="GPS search frequency bias"
              min={-200000}
              max={200000}
              value={draft.frequencyBiasHz}
              disabled={readOnly}
              onChange={(e) =>
                setDraft({...draft, frequencyBiasHz: Number(e.target.value)})
              }
            />
          </label>
          <label>
            Coherent integration
            <select
              aria-label="GPS coherent integration"
              value={draft.coherentMs}
              disabled={readOnly}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  coherentMs: Number(e.target.value),
                  dopplerStepHz: Math.min(
                    draft.dopplerStepHz,
                    500 / Number(e.target.value)
                  )
                })
              }
            >
              {l2 ? (
                <option value={20}>20 ms · one complete CM symbol</option>
              ) : (
                <>
                  <option value={1}>1 ms · tolerates bit transitions</option>
                  <option value={2}>2 ms · narrower carrier bins</option>
                </>
              )}
            </select>
          </label>
          <label>
            Maximum tracking channels
            <select
              aria-label="GPS maximum channels"
              value={draft.maxChannels}
              disabled={readOnly}
              onChange={(e) =>
                setDraft({...draft, maxChannels: Number(e.target.value)})
              }
            >
              {[4, 8, 12, 16].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label>
            Maximum acquisition work per block
            <select
              aria-label="GPS processing budget"
              value={draft.workBudget}
              disabled={readOnly}
              onChange={(e) =>
                setDraft({...draft, workBudget: Number(e.target.value)})
              }
            >
              {[1, 2, 4, 8, 16].map((n) => (
                <option key={n} value={n}>
                  {n} cells
                </option>
              ))}
            </select>
          </label>
          <label>
            Noise-model false-alarm target
            <select
              value={draft.pfa}
              aria-label="GPS false alarm target"
              disabled={readOnly}
              onChange={(e) =>
                setDraft({...draft, pfa: Number(e.target.value)})
              }
            >
              {[0.000001, 0.0001, 0.001, 0.01].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="caption">
          Live GPS searches a snapshot in a separate worker when available. A
          busy worker takes fewer search steps. Tracking receives every IQ
          sample. Replay uses the selected fixed work limit. Carrier offset
          includes satellite Doppler and receiver oscillator error. Longer
          integrations improve sensitivity at greater CPU cost.{" "}
          {l2
            ? "A 40 ms window covers a full CM symbol at every code delay. Each extra integration adds 20 ms. Enter PRNs 1–63 to search GPS individually. Additional codes 159–210 support ranging-code tracking only."
            : "A 2 ms dwell can straddle a navigation-bit transition."}{" "}
          Applying settings restarts acquisition and tracking.
        </p>
      </details>
      <button
        className="button"
        disabled={readOnly}
        onClick={async () => {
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
        }}
      >
        {active ? "Apply & restart GPS" : "Save GPS settings"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="gps-progress" role="status" data-testid="gps-progress">
        {batch ? (
          <>
            {receiverState()} · {seconds.toFixed(3)} s ·{" "}
            {batch.sampleRate / 1e6} MSPS
            <br />
            {renderAcquisition()} · {batch.acquisition.searched} searches
            completed
            <progress
              value={Math.min(batch.acquisition.bin, batch.acquisition.bins)}
              max={batch.acquisition.bins}
            />
          </>
        ) : (
          "Start reception or replay to search the selected GPS PRNs."
        )}
      </div>
      {batch?.runtime && (
        <p className="caption" data-testid="gps-runtime">
          {batch.runtime.engine === "simd"
            ? "SIMD-accelerated FFT"
            : "Portable scalar FFT"}
          {acquisitionMode()}
          {batch.runtime.restoredEphemerides !== undefined &&
            ` · ${batch.runtime.restoredEphemerides} ${l2 ? "L2C" : "L1"} orbit${batch.runtime.restoredEphemerides === 1 ? "" : "s"} restored`}
          {batch.acquisition.priorityPrns?.length ? (
            <>
              {" "}
              · Startup search priority · PRNs{" "}
              {batch.acquisition.priorityPrns.join(", ")}
            </>
          ) : null}
          {batch.runtime.acquisitionLimited && " · Search paced"}
          {batch.runtime.acquisitionError &&
            ` · ${batch.runtime.acquisitionError}`}
        </p>
      )}
      <div className="nfm-readings">
        <div>
          <span>Tracking confirmed</span>
          <strong>
            {channels.filter((c) => c.state === "tracking").length} /{" "}
            {settings.gps.maxChannels}
          </strong>
        </div>
        <div>
          <span>
            {l2 ? "CRC-valid CNAV messages" : "Parity-valid subframes"}
          </span>
          <strong>{channels.reduce((n, c) => n + c.validSubframes, 0)}</strong>
        </div>
        <div>
          <span>Lock losses / stream resets</span>
          <strong>
            {batch?.losses ?? 0} / {batch?.gaps ?? 0}
          </strong>
        </div>
        <div>
          <span>Acquisition / combined DSP time</span>
          <strong>
            {batch
              ? `${batch.acquisitionMs.toFixed(0)} / ${batch.processingMs.toFixed(0)} ms`
              : "—"}
          </strong>
        </div>
      </div>
      {diagnostics && <LossDiagnostics diagnostics={diagnostics} />}
      {!fix && (
        <p className="gps-no-fix" data-testid="gps-no-fix-reason">
          {batch?.reason ||
            "Waiting for at least four tracked satellites with validated transmit times and complete, healthy broadcast ephemeris."}
        </p>
      )}
      <div className="gps-position">
        {fix && batch && <Sky batch={batch} />}
        <dl className="gps-fix-readings" data-testid="gps-position">
          <div>
            <dt>Latitude</dt>
            <dd>{fix ? `${fix.latitude.toFixed(6)}°` : "—"}</dd>
          </div>
          <div>
            <dt>Longitude</dt>
            <dd>{fix ? `${fix.longitude.toFixed(6)}°` : "—"}</dd>
          </div>
          <div>
            <dt>Ellipsoidal altitude</dt>
            <dd>{fix ? `${fix.altitudeM.toFixed(1)} m` : "—"}</dd>
          </div>
          <div>
            <dt>Sample-clock bias</dt>
            <dd>{fix ? `${(fix.clockBiasS * 1e6).toFixed(3)} µs` : "—"}</dd>
          </div>
          <div>
            <dt>Satellites used</dt>
            <dd>{fix?.satellites.map((s) => `G${s.prn}`).join(", ") || "—"}</dd>
          </div>
          <div>
            <dt>GDOP / PDOP / HDOP</dt>
            <dd>
              {fix
                ? [fix.gdop, fix.pdop, fix.hdop]
                    .map((n) => n.toFixed(2))
                    .join(" / ")
                : "—"}
            </dd>
          </div>
          <div>
            <dt>Range residual RMS</dt>
            <dd>{fix ? `${fix.residualRmsM.toFixed(1)} m` : "—"}</dd>
          </div>
          <div>
            <dt>Modelled horizontal σ</dt>
            <dd>{fix ? `${fix.horizontalSigmaM.toFixed(1)} m` : "—"}</dd>
          </div>
          <div>
            <dt>UTC from broadcast parameters</dt>
            <dd>
              {fix?.utcUnixSeconds != null
                ? new Date(fix.utcUnixSeconds * 1000).toISOString()
                : "Unavailable"}
            </dd>
          </div>
        </dl>
      </div>
      <GpsPositionActions batch={batch} active={active} />
      <p className="caption">
        {l2
          ? "CM repeats every 20 ms and CL every 1.5 s. Phase counts 1.023 MHz slots. Ranging uses CNAV transmit time and the tracked CM epoch."
          : "Code phase repeats every millisecond. Ranging requires navigation timing."}{" "}
        The clock bias is relative to an RF-derived sample-clock epoch. Position
        uses decoded broadcast ephemeris, satellite clock corrections and Earth
        rotation; ionosphere correction{" "}
        {fix?.ionosphereCorrected ? "applied" : "awaits broadcast parameters"}.
        Standard-atmosphere troposphere estimation{" "}
        {fix ? "applied" : "awaits a solution"}.{" "}
        {l2
          ? "Live reception checks saved L2C orbits against the device clock. A fix requires fresh CNAV timing."
          : "The date resolves the GPS week era. Live reception also checks cached orbits against the device clock."}
      </p>
      <div className="gps-table-scroll">
        <table className="gps-table" data-testid="gps-satellites">
          <thead>
            <tr>
              <th>PRN</th>
              <th>{l2 ? "CM state" : "State"}</th>
              {l2 && <th>CL pilot</th>}
              <th>C/N₀ dB-Hz</th>
              <th>Carrier Hz</th>
              <th>{l2 ? "CM phase (slots)" : "Code chips"}</th>
              <th>DLL error</th>
              <th>Lock s</th>
              <th>{l2 ? "CNAV sync" : "Bit sync"}</th>
              <th>{l2 ? "Valid CNAV" : "Valid SF"}</th>
              {l2 && <th>Integrity</th>}
              <th>Week / TOW</th>
              <th>Ephemeris</th>
              <th>Health</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((prn) => {
              const c = channels.find((c) => c.prn === prn);
              const p = results.find((p) => p.prn === prn);
              const searchStatus = () => {
                if (batch?.acquisition.prn === prn) {
                  return "Searching";
                }
                if (p?.accepted) {
                  return "Detected";
                }
                return "Rejected";
              };
              const clStatus = () => {
                if (c?.clEpoch != null) {
                  return `Locked · ${c.clEpoch + 1}/75`;
                }
                if (c) {
                  return "Searching";
                }
                return "—";
              };
              const bitStatus = () => {
                if (c?.bitSync) {
                  return "Locked";
                }
                if (c) {
                  return "Searching";
                }
                return "—";
              };
              const ephemerisStatus = () => {
                if (c?.ephemeris) {
                  if (
                    batch?.ephemerides.find((e) => e.prn === prn)?.cnav
                      ?.integrity
                  ) {
                    return "Enhanced";
                  }
                  return "Legacy";
                }
                return "—";
              };
              const ephemerisSource = () => {
                if (c?.ephemeris) {
                  if (
                    batch?.ephemerides.some((e) => e.prn === c.prn && e.cached)
                  ) {
                    return "Cached";
                  }
                  return "Ready";
                }
                if (c) {
                  if (l2) {
                    return "Waiting for CNAV";
                  }
                  return "Waiting for SF 1–3";
                }
                return "—";
              };
              const healthLabel = () => {
                if (c?.health == null) {
                  return "Unknown";
                }
                if (c.health === 0) {
                  return "Healthy";
                }
                return `Unhealthy (${c.health})`;
              };
              return (
                <tr key={prn} data-prn={prn}>
                  <td>G{prn.toString().padStart(2, "0")}</td>
                  <td>
                    <span
                      className={`gps-state ${c?.state === "tracking" ? "locked" : ""}`}
                    >
                      {c?.state ?? searchStatus()}
                    </span>
                  </td>
                  {l2 && <td>{clStatus()}</td>}
                  <td>{c?.cn0?.toFixed(1) ?? "—"}</td>
                  <td>{(c?.dopplerHz ?? p?.dopplerHz)?.toFixed(1) ?? "—"}</td>
                  <td>{c?.codePhaseChips.toFixed(3) ?? "—"}</td>
                  <td>{c?.codeErrorChips.toFixed(3) ?? "—"}</td>
                  <td>{c?.lockSeconds.toFixed(1) ?? "—"}</td>
                  <td>{bitStatus()}</td>
                  <td>{c?.validSubframes ?? "—"}</td>
                  {l2 && <td>{ephemerisStatus()}</td>}
                  <td>
                    {c?.tow != null
                      ? `${c.gpsWeek ?? "?"}${l2 || c.weekEraResolved ? "" : " mod 1024"} / ${c.tow.toFixed(3)}`
                      : "—"}
                  </td>
                  <td>{ephemerisSource()}</td>
                  <td>{healthLabel()}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <details className="gps-diagnostics">
        <summary>Acquisition correlation evidence</summary>
        {results.length ? (
          <>
            <label>
              Inspect PRN
              <select
                aria-label="GPS correlation PRN"
                value={inspected?.prn}
                onChange={(e) => setInspectPrn(Number(e.target.value))}
              >
                {results.map((p) => (
                  <option key={p.prn} value={p.prn}>
                    G{p.prn} · {p.accepted ? "detected" : "rejected"}
                  </option>
                ))}
              </select>
            </label>
            {inspected && (
              <Correlation
                peak={inspected}
                period={l2 ? 20460 : 1023}
                rate={batch!.sampleRate}
              />
            )}
          </>
        ) : (
          <p className="caption">
            The first completed PRN search will appear here.
          </p>
        )}
      </details>
      <details className="gps-diagnostics">
        <summary>
          Navigation messages · {frames.length} retained{" "}
          {l2 ? "CRC-valid CNAV messages" : "parity-valid subframes"}
        </summary>
        {renderNavigation()}
      </details>
      <button className="button" disabled={!batch} onClick={exportData}>
        Export GPS observations & navigation
      </button>
      <details className="gps-replay">
        <summary>Replay GPS IQ</summary>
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
}

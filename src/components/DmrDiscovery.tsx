import {useEffect, useRef, useState} from "react";
import type {ReceiverInfo} from "../sources/model";
import type {Repeater} from "../dmr/capacity";
import {
  proposals,
  runSurvey,
  scanWindows,
  type AcquireSurvey,
  type Progress,
  type ScanWindow,
  type Suggestion
} from "../dmr/discovery";

interface Props {
  receiver: ReceiverInfo;
  channel: number;
  live: boolean;
  disabled: boolean;
  onAcquire: AcquireSurvey;
  inputs: Repeater[];
  color: string;
  onUse: (items: Suggestion[]) => void;
}

const mhz = (hz: number) => (hz / 1e6).toFixed(6).replace(/0{1,2}$/, "");
const keyOf = (r: Suggestion) => [r.hz, r.color, r.number].join("-");
interface Scan {
  windows: ScanWindow[];
  duration: number;
  progress: Progress;
}

export function DmrDiscovery({
  receiver,
  channel,
  live,
  disabled,
  onAcquire,
  inputs,
  color,
  onUse
}: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [duration, setDuration] = useState(30);
  const [scan, setScan] = useState<Scan>();
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!live) {
      controller.current?.abort();
    }
  }, [live]);

  async function start() {
    if (controller.current || !live || disabled) {
      return;
    }
    setError("");
    setMessage("");
    try {
      const windows = scanWindows(text, receiver);
      const control = (controller.current = new AbortController());
      setSelected([]);
      setRunning(true);
      setScan(undefined);
      await runSurvey(
        onAcquire,
        windows,
        duration,
        control.signal,
        (progress) => {
          setScan({windows, duration, progress});
        }
      );
      setMessage(
        control.signal.aborted ? "Stopped · partial results" : "Scan complete"
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      controller.current = null;
      setRunning(false);
    }
  }
  const progress = scan?.progress;
  const carriers = progress?.carriers ?? [];
  const suggestions = proposals(carriers);
  const chosen = suggestions.filter((r) => selected.includes(keyOf(r)));
  const current = scan && scan.windows[scan.progress.index];
  const conflict =
    !!chosen.length &&
    chosen.some(
      (r) =>
        r.color !== chosen[0].color ||
        (color !== "" && r.color !== Number(color)) ||
        inputs.some(
          (i) =>
            (i.hz === r.hz || i.number === r.number) &&
            (i.hz !== r.hz || i.number !== r.number)
        )
    );
  const total = scan?.windows.length ?? 0;

  const scanStatus = () => {
    if (running && scan && current) {
      return `Window ${scan.progress.index + 1} of ${total} · ${Math.floor(scan.progress.seconds)} / ${scan.duration} s · ${current.frequencies.map(mhz).join(", ")} MHz`;
    }
    if (!live) {
      return "Connect a tunable live receiver and finish any IQ recording to scan.";
    }
    return message;
  };
  return (
    <div className="dmr-discovery">
      <div className="ais-toolbar">
        <button
          type="button"
          className="button"
          aria-expanded={open}
          disabled={running}
          onClick={() => {
            if (!open && !text) {
              setText(
                Array.from(new Set([channel, ...inputs.map((r) => r.hz)]))
                  .map(mhz)
                  .join(", ")
              );
            }
            setOpen(!open);
          }}
        >
          Discover channel plan
        </button>
        {!open && (
          <span className="caption">
            Learn repeater numbers from live traffic.
          </span>
        )}
      </div>
      {open && (
        <>
          <p className="caption">
            Paste likely downlinks for one Capacity Plus site. We listen to up
            to eight at once, then retune as needed. Scanning pauses audio and
            starts a fresh DMR session. Your tuning returns when the scan ends.
          </p>
          <div className="ais-controls">
            <label>
              Candidate downlinks (MHz)
              <textarea
                rows={2}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Separate frequencies with commas or new lines"
                disabled={running}
              />
            </label>
            <label>
              Listen per window
              <select
                value={duration}
                disabled={running}
                onChange={(e) => setDuration(Number(e.target.value))}
              >
                {[10, 30, 60, 180, 600].map((n) => (
                  <option key={n} value={n}>
                    {n >= 60 ? n / 60 + " min" : n + " seconds"}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="ais-toolbar">
            {running ? (
              <button
                type="button"
                className="button"
                onClick={() => controller.current?.abort()}
              >
                Stop scan
              </button>
            ) : (
              <button
                type="button"
                className="button primary"
                onClick={start}
                disabled={disabled || !live}
              >
                Start scan
              </button>
            )}
            <span role="status" className="caption">
              {scanStatus()}
            </span>
          </div>
          {error && <p role="alert">{error}</p>}
          {scan && (
            <>
              {running && (
                <progress
                  aria-label="Channel discovery progress"
                  max={total}
                  value={
                    scan.progress.index + scan.progress.seconds / scan.duration
                  }
                />
              )}
              <div
                className="dmr-map-list"
                aria-label="Channel discovery results"
              >
                {scan.windows.flatMap((w, i) =>
                  w.frequencies.map((hz) => {
                    const heard = carriers.filter((c) => c.hz === hz);
                    const rows = suggestions.filter((r) => r.hz === hz);
                    const windowStatus = () => {
                      if (i > scan.progress.index) {
                        if (running) {
                          return "Pending";
                        }
                        return "Skipped";
                      }
                      if (running && i === scan.progress.index) {
                        return "Listening…";
                      }
                      return "No valid DMR heard";
                    };
                    return (
                      <div key={hz}>
                        <strong>{mhz(hz)} MHz</strong>
                        {!heard.length && <span>{windowStatus()}</span>}
                        {heard.map((c) => (
                          <span key={c.color}>
                            CC {c.color}
                            {c.sites.length
                              ? " · Site " + c.sites.join(" / ")
                              : ""}
                            {c.controls
                              ? ` · Capacity Plus · ${c.controls} reports · Last rest LSN ${c.rest}`
                              : " · DMR"}
                            {c.voice ? " · Group voice" : ""}
                          </span>
                        ))}
                        {rows.map((r) => (
                          <label key={keyOf(r)} data-confidence={r.confidence}>
                            <input
                              type="checkbox"
                              checked={selected.includes(keyOf(r))}
                              disabled={running || r.confidence === "Conflict"}
                              onChange={(e) =>
                                setSelected(
                                  e.target.checked
                                    ? [...selected, keyOf(r)]
                                    : selected.filter((k) => k !== keyOf(r))
                                )
                              }
                            />
                            <span>
                              <b>
                                R{r.number} · CC {r.color} · {r.confidence}
                              </b>
                              <br />
                              {r.matches
                                ? `${r.matches} matched call${r.matches === 1 ? "" : "s"} · Last TG ${r.lastGroup} on LSN ${r.lastLSN}`
                                : `${r.beacons} beacons · ${r.corroborated} backed by another carrier`}
                            </span>
                          </label>
                        ))}
                        {!!heard.length && !rows.length && (
                          <span>No assignment yet</span>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
              {suggestions.length > 0 ? (
                <>
                  <p className="caption">
                    High requires two matched calls. Medium means one. Low uses
                    repeated rest reports alone and may point to a different
                    repeater. Verify before using.
                  </p>
                  {suggestions.some((r) => r.confidence === "Conflict") && (
                    <p className="caption">
                      Conflicting assignments or site IDs share a color code.
                      Narrow the list to a single site and scan again.
                    </p>
                  )}
                  <div className="ais-toolbar">
                    <button
                      type="button"
                      disabled={
                        disabled || running || !chosen.length || conflict
                      }
                      className="button"
                      onClick={() => {
                        onUse(chosen);
                        setSelected([]);
                        setMessage(
                          "Added to draft · review below and apply to save."
                        );
                      }}
                    >
                      Use selected mappings
                    </button>
                    {conflict && (
                      <span role="alert">
                        Choose one color code and clear conflicting entries in
                        the draft below.
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <p className="caption">
                  {running
                    ? "Waiting for repeat beacons or talkgroup matches…"
                    : "No assignment found. Listen longer during active calls and include the site’s other downlinks in the same window."}
                </p>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

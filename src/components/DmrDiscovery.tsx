import {ChevronRight} from "lucide-react";
import {channelMHz} from "./dmr-format";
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
import {DmrSurveyResults} from "./DmrSurveyResults";
import {DmrSurveyActions} from "./DmrSurveyActions";

interface IDmrDiscoveryProps {
  receiver: ReceiverInfo;
  channel: number;
  live: boolean;
  disabled: boolean;
  onAcquire: AcquireSurvey;
  inputs: Repeater[];
  color: string;
  onUse: (items: Suggestion[]) => void;
}

export interface Scan {
  windows: ScanWindow[];
  duration: number;
  progress: Progress;
}

export const DmrDiscovery: React.FC<IDmrDiscoveryProps> = ({
  receiver,
  channel,
  live,
  disabled,
  onAcquire,
  inputs,
  color,
  onUse
}) => {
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

  const start = async () => {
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
  };
  const progress = scan?.progress;
  const carriers = progress?.carriers ?? [];
  const suggestions = proposals(carriers);
  const current = scan && scan.windows[scan.progress.index];
  const total = scan?.windows.length ?? 0;

  const scanStatus = () => {
    if (running && scan && current) {
      return `Window ${scan.progress.index + 1} of ${total} · ${Math.floor(scan.progress.seconds)} / ${scan.duration} s · ${current.frequencies.map(channelMHz).join(", ")} MHz`;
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
          className="inline-disclosure"
          aria-expanded={open}
          disabled={running}
          onClick={() => {
            if (!open && !text) {
              setText(
                Array.from(new Set([channel, ...inputs.map((r) => r.hz)]))
                  .map(channelMHz)
                  .join(", ")
              );
            }
            setOpen(!open);
          }}
        >
          <ChevronRight className="disclosure-chevron" size={16} aria-hidden />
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
                onClick={() => void start()}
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
              <DmrSurveyResults
                scan={scan}
                carriers={carriers}
                suggestions={suggestions}
                running={running}
                selected={selected}
                setSelected={setSelected}
              />
              <DmrSurveyActions
                suggestions={suggestions}
                selected={selected}
                color={color}
                inputs={inputs}
                disabled={disabled}
                running={running}
                onUse={onUse}
                setSelected={setSelected}
                setMessage={setMessage}
              />
            </>
          )}
        </>
      )}
    </div>
  );
};

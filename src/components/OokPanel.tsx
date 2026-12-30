import {SquareActivity} from "lucide-react";
import {downloadText} from "../download";
import {CollapsibleSection} from "./CollapsibleSection";
import {useState} from "react";
import type {OokOptions, OokCapture, OokStatus} from "../ook/model";
import {OokSettings} from "./OokSettings";
import {OokCaptureDetails} from "./OokCaptureDetails";

interface IOokPanelProps {
  status: OokStatus | null;
  captures: OokCapture[];
  options: OokOptions;
  active: boolean;
  test: boolean;
  busy: boolean;
  onApply: (o: OokOptions) => Promise<boolean>;
  onClear: () => void;
}

export const OokPanel: React.FC<IOokPanelProps> = ({
  status,
  captures,
  options,
  active,
  test,
  busy,
  onApply,
  onClear
}) => {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = captures.find((c) => c.id === selectedId) ?? captures.at(-1);
  const [showBytes, setShowBytes] = useState(true);
  const pulseStatus = () => {
    if (!active) {
      return "Stopped";
    }
    if (status?.high) {
      return "High level";
    }
    return "Listening for bursts";
  };

  return (
    <CollapsibleSection
      icon={SquareActivity}
      className="ook-panel"
      aria-label="OOK / ASK reception"
      title="OOK / ASK pulse analyzer"
      header={
        <div className="nfm-heading">
          <h2>OOK / ASK pulse analyzer</h2>
          <span className={`chip ${active && status?.high ? "p25-lock" : ""}`}>
            {pulseStatus()}
          </span>
        </div>
      }
    >
      {test && (
        <p className="p25-test-note">
          GENERATED OOK / ASK IQ · 433.920 MHz · alternating on/off and
          nonzero-low ASK. Test payload A6: PWM 500 / 1000 µs high, 500 µs low,
          once per second. Not received radio traffic.
        </p>
      )}
      <p className="caption">
        Binary amplitude keying: capture high/low timings, then choose a bit
        interpretation. Device identity, payload fields, and checksums require a
        device-specific protocol.
      </p>
      <div className="nfm-readings ook-readings">
        <div>
          <span>Channel level</span>
          <strong>{status ? `${status.level.toFixed(1)} dBFS` : "—"}</strong>
        </div>
        <div>
          <span>Slicing threshold</span>
          <strong data-testid="ook-threshold">
            {status ? `${status.threshold.toFixed(1)} dBFS` : "—"}
          </strong>
        </div>
        <div>
          <span>Bursts / discarded</span>
          <strong data-testid="ook-count">
            {status ? `${status.bursts} / ${status.rejected}` : "0 / 0"}
          </strong>
        </div>
        <div>
          <span>Timing resolution</span>
          <strong>8.33 µs · 120 kSPS</strong>
        </div>
      </div>
      {status && (
        <div className="ook-envelope">
          <svg
            role="img"
            aria-label="OOK envelope and threshold"
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
          >
            <line
              x1="12"
              x2="988"
              y1={10 + (Math.min(90, -status.threshold) / 90) * 80}
              y2={10 + (Math.min(90, -status.threshold) / 90) * 80}
              className="ook-threshold-line"
            />
            <polyline
              points={status.trace
                .map(
                  (v, i) =>
                    `${12 + (i / 511) * 976},${10 + (Math.min(90, Math.max(0, -v)) / 90) * 80}`
                )
                .join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <div className="ook-axis">
            <span>
              −{((status.trace.length / status.traceRate) * 1000).toFixed(1)} ms
            </span>
            <span>0 ms · 0 to −90 dBFS</span>
          </div>
          <p className="caption">
            Live envelope snapshot · dashed line: slicing threshold · short
            bursts may fall between updates.
          </p>
        </div>
      )}
      <OokSettings options={options} onApply={onApply} busy={busy} />
      <div className="ook-history-heading">
        <h3>
          Captured bursts <span>({captures.length} / 100)</span>
        </h3>
        <div className="ook-actions">
          <button
            className="button"
            disabled={!captures.length}
            onClick={() =>
              downloadText(
                "ook-captures.json",
                JSON.stringify({version: 1, captures}, null, 2),
                "application/json"
              )
            }
          >
            Export captures JSON
          </button>
          <button
            className="button"
            disabled={!captures.length}
            onClick={() => {
              setSelectedId(null);
              onClear();
            }}
          >
            Clear bursts
          </button>
        </div>
      </div>
      <label className="ook-capture-select">
        Inspect burst
        <select
          aria-label="Inspect OOK burst"
          value={selectedId ?? "latest"}
          onChange={(e) =>
            setSelectedId(
              e.target.value === "latest" ? null : Number(e.target.value)
            )
          }
        >
          <option value="latest">Follow latest burst</option>
          {captures.toReversed().map((c) => (
            <option value={c.id} key={c.id}>
              #{c.id} · {(c.frequency / 1e6).toFixed(4)} MHz ·{" "}
              {Math.ceil(c.durations.length / 2)} pulses ·{" "}
              {c.test ? "GENERATED" : "RF"} · {c.receivedAt}
            </option>
          ))}
        </select>
      </label>
      {!selected ? (
        <p className="ook-empty">
          No bursts yet. Tune a signal and start the receiver, or try the
          generated OOK test.
        </p>
      ) : (
        <OokCaptureDetails
          selected={selected}
          options={options}
          showBytes={showBytes}
          setShowBytes={setShowBytes}
        />
      )}
    </CollapsibleSection>
  );
};

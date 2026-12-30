import {CollapsibleSection} from "./CollapsibleSection";
import {Clock3, Radio} from "lucide-react";
import type {WwvStatus} from "../types";

interface IWwvPanelProps {
  status: WwvStatus | null;
  active: boolean;
  test: boolean;
  testSpeed: number;
}

export const WwvPanel: React.FC<IWwvPanelProps> = ({
  status,
  active,
  test,
  testSpeed
}) => {
  const frame = status?.frame;
  const epoch = frame
    ? new Date(
        Date.UTC(frame.year, 0, frame.dayOfYear, frame.hour, frame.minute)
      )
    : null;
  const stale = !!status?.error || !active || !status?.synchronized;
  let stage;
  if (!active) {
    stage = "Waiting for receiver";
  } else if (status?.confirmed) {
    stage = "Time code confirmed";
  } else if (frame && !stale) {
    stage = "Candidate · awaiting next minute";
  } else if (status?.synchronized) {
    stage = "Minute synchronized · collecting bits";
  } else {
    stage = "Searching for minute synchronization";
  }
  const symbols = status?.symbols ?? Array<number>(60).fill(-2);
  const label = (s: number) => {
    if (s === 2) {
      return "M";
    }
    if (s === -1) {
      return "—";
    }
    if (s === -2) {
      return "·";
    }
    return String(s);
  };
  const frameLabel = () => {
    if (frame) {
      if (stale) {
        return "Last decoded minute · sync lost";
      }
      if (frame.confirmed) {
        return "Confirmed frame start (UTC)";
      }
      return "Candidate frame start (UTC)";
    }
    return "Decoded UTC minute";
  };
  const symbolLabel = () => {
    if (status) {
      if (status.symbol === 2) {
        return "Position marker";
      }
      if (status.symbol >= 0) {
        return `Binary ${status.symbol}`;
      }
      return "Unclassified / no pulse";
    }
    return "No pulse measured";
  };
  const leapLabel = () => {
    if (frame) {
      if (frame.leapWarning) {
        return "Yes";
      }
      return "No";
    }
    return "—";
  };

  return (
    <CollapsibleSection
      className="wwv-panel"
      aria-label="WWV digital time code"
      title="WWV digital time code"
      header={
        <div className="wwv-heading">
          <h2>
            <Clock3 size={18} /> WWV digital time code
          </h2>
          <span
            className={
              status?.confirmed && active ? "wwv-stage confirmed" : "wwv-stage"
            }
          >
            {stage}
          </span>
        </div>
      }
    >
      {test && (
        <p className="wwv-test-label">
          <Radio size={14} /> Generated test transmission · fixed 2026-11-20
          fixture · {testSpeed}× ·{" "}
          {testSpeed > 1 ? "audio muted" : "audio available"}
        </p>
      )}
      <div className="wwv-readout">
        <div>
          <span className="field-label">{frameLabel()}</span>
          <time data-testid="wwv-time" dateTime={epoch?.toISOString()}>
            {epoch
              ? epoch.toISOString().slice(0, 16).replace("T", " ") + " UTC"
              : "Waiting for a valid frame"}
          </time>
          <p className="caption">
            Time is decoded from radio samples. The timestamp identifies the
            start of its one-minute frame.
          </p>
        </div>
        <div className="wwv-pulse">
          <span>Last 100 Hz pulse</span>
          <strong>
            {status?.pulseMs ? `${Math.round(status.pulseMs)} ms` : "—"}
          </strong>
          <small>{symbolLabel()}</small>
        </div>
      </div>
      <div className="wwv-bits" aria-label="Received 60-second frame">
        {symbols.map((s, i) => {
          const symbolKind = () => {
            if (s === 2) {
              return "marker";
            }
            if (s === -1) {
              return "minute gap";
            }
            if (s === -2) {
              return "not received";
            }
            return `bit ${s}`;
          };
          const symbolTitle = () => {
            if (s === -2) {
              return "unknown";
            }
            if (s === -1) {
              return "gap";
            }
            if (s === 2) {
              return "marker";
            }
            return s;
          };
          return (
            <span
              key={i}
              title={`Second ${i}: ${symbolKind()}`}
              className={`symbol symbol-${symbolTitle()} ${status?.second === i ? "current" : ""}`}
            >
              <small>{i.toString().padStart(2, "0")}</small>
              <b>{label(s)}</b>
            </span>
          );
        })}
      </div>
      <div className="wwv-legend">
        <span>0 ≈ 170 ms</span>
        <span>1 ≈ 470 ms</span>
        <span>M ≈ 770 ms</span>
        <span>— minute-reference gap</span>
      </div>
      <div className="wwv-data">
        <div>
          <span>Day of year</span>
          <strong>{frame?.dayOfYear ?? "—"}</strong>
        </div>
        <div>
          <span>DUT1</span>
          <strong>
            {frame
              ? `${frame.dut1 >= 0 ? "+" : ""}${frame.dut1.toFixed(1)} s`
              : "—"}
          </strong>
        </div>
        <div>
          <span>DST bits #1 / #2</span>
          <strong>
            {frame ? `${Number(frame.dst1)} / ${Number(frame.dst2)}` : "—"}
          </strong>
        </div>
        <div>
          <span>Leap warning</span>
          <strong>{leapLabel()}</strong>
        </div>
        <div>
          <span>Valid / rejected</span>
          <strong>
            {status
              ? `${status.validFrames} / ${status.rejectedFrames}`
              : "0 / 0"}
          </strong>
        </div>
      </div>
      <p className="caption">
        {status?.error ? `Acquisition: ${status.error}. ` : ""}Two consecutive
        valid minute frames are required for confirmation. Allow up to about
        three minutes from an arbitrary start. Year assumes 2000–2099; no
        computer-clock correction is applied.
      </p>
    </CollapsibleSection>
  );
};

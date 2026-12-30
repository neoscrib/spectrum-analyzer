import {Summary} from "./Summary";
import {RadioTower} from "lucide-react";
import {CollapsibleSection} from "./CollapsibleSection";
import {InlineSelect} from "./InlineSelect";
import {useState} from "react";
import {
  broadcastClock,
  ptyLabel,
  type RdsRegion,
  type RdsStatus
} from "../rds/model";

interface IRdsPanelProps {
  status: RdsStatus | null;
  enabled: boolean;
  disabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  active: boolean;
  test: boolean;
}

export const RdsPanel: React.FC<IRdsPanelProps> = ({
  status,
  enabled,
  disabled,
  onEnabledChange,
  active,
  test
}) => {
  const [region, setRegion] = useState<RdsRegion>(() => {
    try {
      return localStorage.getItem("spectrum-rds-region") === "rds"
        ? "rds"
        : "rbds";
    } catch {
      return "rbds";
    }
  });
  const receiving = enabled && active && !!status?.synchronized;
  let state;
  if (!enabled) {
    state = "Disabled";
  } else if (!active) {
    state = "Stopped";
  } else if (receiving) {
    state = "Receiving";
  } else if (status?.pi !== null && status?.pi !== undefined) {
    state = "Signal lost";
  } else {
    state = "Searching";
  }
  const clock = broadcastClock(status?.clock ?? null);
  const programLabel = () => {
    if (status?.tp === null || status?.tp === undefined) {
      return "—";
    }
    if (status.tp) {
      return "Yes";
    }
    return "No";
  };
  const announcementLabel = () => {
    if (status?.ta === null || status?.ta === undefined) {
      return "—";
    }
    if (status.ta) {
      return "Active";
    }
    return "Inactive";
  };
  const musicLabel = () => {
    if (status?.music === null || status?.music === undefined) {
      return "—";
    }
    if (status.music) {
      return "Music";
    }
    return "Speech";
  };

  return (
    <CollapsibleSection
      icon={RadioTower}
      className="decoder-details rds-panel"
      aria-label="RDS/RBDS reception"
      title="RDS / RBDS"
      defaultOpen={false}
      header={
        <div className="decoder-heading">
          <h2>RDS / RBDS</h2>
          <span
            className={`chip ${receiving ? "p25-lock" : ""}`}
            data-testid="rds-state"
          >
            {state}
          </span>
        </div>
      }
    >
      <label className="checkbox-label rds-toggle">
        <input
          type="checkbox"
          checked={enabled}
          disabled={disabled}
          onChange={(e) => onEnabledChange(e.target.checked)}
        />
        Decode RDS/RBDS
      </label>
      {enabled ? (
        <>
          {test && (
            <p className="p25-test-note">
              Generated FM/RDS test signal · Synthetic station data, not
              received broadcast information.
            </p>
          )}
          <dl className="rds-identity">
            <div>
              <dt>Station name · PS</dt>
              <dd data-testid="rds-ps">
                {status?.ps || "Awaiting complete name"}
              </dd>
            </div>
            <div>
              <dt>PI code</dt>
              <dd data-testid="rds-pi">
                {status?.pi !== null && status?.pi !== undefined
                  ? status.pi.toString(16).toUpperCase().padStart(4, "0")
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>Program type</dt>
              <dd data-testid="rds-pty">
                {ptyLabel(status?.pty ?? null, region)}
              </dd>
            </div>
          </dl>
          <div className="rds-text">
            <span className="field-label">RadioText</span>
            <p data-testid="rds-text">
              {status?.radioText ||
                (receiving
                  ? "Waiting for complete RadioText…"
                  : "Waiting for CRC-valid RDS groups…")}
            </p>
          </div>
          <div className="rds-footer">
            <label>
              PTY labels
              <InlineSelect
                aria-label="RDS program type region"
                value={region}
                onChange={(e) => {
                  const value = e.target.value as RdsRegion;
                  setRegion(value);
                  try {
                    localStorage.setItem("spectrum-rds-region", value);
                  } catch {
                    /* Optional preference. */
                  }
                }}
              >
                <option value="rbds">RBDS · North America</option>
                <option value="rds">RDS · International</option>
              </InlineSelect>
            </label>
            <span data-testid="rds-valid">
              {status?.validGroups ?? 0} CRC-valid groups
            </span>
            {status?.secondsSinceGroup !== null &&
              status?.secondsSinceGroup !== undefined &&
              active && (
                <span>
                  Last valid {status.secondsSinceGroup.toFixed(1)} s ago
                </span>
              )}
          </div>
          <details className="rds-details">
            <Summary>Broadcast details</Summary>
            <table>
              <tbody>
                <tr>
                  <th>Traffic program · TP</th>
                  <td>{programLabel()}</td>
                </tr>
                <tr>
                  <th>Traffic announcement · TA</th>
                  <td>{announcementLabel()}</td>
                </tr>
                <tr>
                  <th>Music / speech flag</th>
                  <td>{musicLabel()}</td>
                </tr>
                {clock && (
                  <tr>
                    <th>Broadcast clock</th>
                    <td data-testid="rds-clock">{clock}</td>
                  </tr>
                )}
                <tr>
                  <th>Group types</th>
                  <td>
                    {status?.groupTypes
                      .map((count, kind) =>
                        count
                          ? `${Math.floor(kind / 2)}${kind % 2 ? "B" : "A"}: ${count}`
                          : null
                      )
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </td>
                </tr>
                <tr>
                  <th>Last validated group</th>
                  <td className="mono-text">
                    {status?.lastGroup
                      ?.map((word) =>
                        word.toString(16).toUpperCase().padStart(4, "0")
                      )
                      .join(" ") || "—"}
                  </td>
                </tr>
              </tbody>
            </table>
          </details>
          <p className="caption">
            Only complete CRC-valid groups update station data. Two groups with
            the same PI confirm reception; a 57 kHz peak alone does not.{" "}
            {(!active || !receiving) &&
            status?.pi !== null &&
            status?.pi !== undefined
              ? "Displayed fields are last decoded information."
              : ""}
          </p>
        </>
      ) : (
        <p className="caption">Enable decoding to read station information.</p>
      )}
    </CollapsibleSection>
  );
};

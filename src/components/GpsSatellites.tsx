import type {GpsBatch, GpsPeak, GpsChannel} from "../gps/model";

interface IGpsSatellitesProps {
  results: GpsPeak[];
  channels: GpsChannel[];
  batch: GpsBatch | null;
  l2: boolean;
}

export const GpsSatellites: React.FC<IGpsSatellitesProps> = ({
  results,
  channels,
  batch,
  l2
}) => {
  const rows = [
    ...new Set([
      ...results.map((p) => p.prn),
      ...channels.map((c) => c.prn),
      ...(batch?.acquisition.prn ? [batch.acquisition.prn] : [])
    ])
  ].sort((a, b) => a - b);

  return (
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
                  batch?.ephemerides.find((e) => e.prn === prn)?.cnav?.integrity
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
  );
};

import {Summary} from "./Summary";
import {AIS_CHANNELS, type AisBatch} from "../ais/model";
import type {Settings} from "../model";
import {formatAisNumber} from "./ais-format";

interface IAisDiagnosticsProps {
  b: AisBatch | null;
  backlog: number;
  settings: Settings;
}

export const AisDiagnostics: React.FC<IAisDiagnosticsProps> = ({
  b,
  backlog,
  settings
}) => {
  return (
    <details className="ais-details" data-testid="ais-diagnostics">
      <Summary>Receiver diagnostics</Summary>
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
                <td>{formatAisNumber(c.frequencyOffsetHz, 0)} Hz</td>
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
        Stream discontinuities: {b?.stats.discontinuities ?? 0} · output drops:{" "}
        {b?.stats.dropped ?? 0} · malformed messages: {b?.stats.malformed ?? 0}{" "}
        · expired/evicted entities: {b?.stats.evicted ?? 0} · worker backlog:{" "}
        {backlog}
        <br />
        Input: {Number(b?.input.sampleRate ?? settings.sampleRate) / 1e6} MSPS ·
        common decimation {b?.stats.decimation ?? "—"}×
      </p>
    </details>
  );
};

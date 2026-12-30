import {Summary} from "./Summary";
import type {SameBatch, SameRecord} from "../same/model";

interface ISameDiagnosticsProps {
  records: SameRecord[];
  diagnostics: Record<string, SameBatch>;
}

export const SameDiagnostics: React.FC<ISameDiagnosticsProps> = ({
  records,
  diagnostics
}) => {
  return (
    <details className="same-diagnostics">
      <Summary>Decoder diagnostics</Summary>
      <p className="caption">
        Retained headers: {records.filter((r) => r.header).length} parsed /{" "}
        {records.filter((r) => r.verification === "recovered").length} recovered
        / {records.filter((r) => r.kind === "candidate").length} incomplete.
        AFSK state is a 40 ms observation; synchronization comes from the modem.
      </p>
      {Object.entries(diagnostics).map(([key, b]) => (
        <div key={key}>
          <p className="caption">
            {key} · {b.sampleRate} Hz audio · {b.processingMs.toFixed(2)} ms
            processing per reported interval
          </p>
          <dl className="same-fields">
            <div>
              <dt>AFSK / synchronization</dt>
              <dd>
                {b.diagnostics?.afsk} · {b.diagnostics?.link}
              </dd>
            </div>
            <div>
              <dt>Bursts / assembled / rejected</dt>
              <dd>
                {b.diagnostics?.bursts} / {b.diagnostics?.messages} /{" "}
                {b.diagnostics?.rejected}
              </dd>
            </div>
            <div>
              <dt>Sync losses / output drops / missing EOM timeouts</dt>
              <dd>
                {b.diagnostics?.syncLosses} / {b.diagnostics?.dropped} /{" "}
                {b.diagnostics?.timedOut ?? 0}
              </dd>
            </div>
            <div>
              <dt>Last assembled decode</dt>
              <dd>
                {b.diagnostics?.lastSuccess === null
                  ? "None"
                  : `${((b.diagnostics?.lastSuccess ?? 0) + b.sourceSeconds).toFixed(3)} s into source`}
              </dd>
            </div>
          </dl>
        </div>
      ))}
    </details>
  );
};

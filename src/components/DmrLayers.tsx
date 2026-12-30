import {Summary} from "./Summary";
import {
  eventLabel,
  receiveUTC,
  type DmrEvent,
  type DmrBatch
} from "../dmr/model";
import {diagnostic} from "../dmr/export";
import {mhz, time} from "./dmr-format";

interface IDmrLayersProps {
  e: DmrEvent;
  b: DmrBatch;
}

export const DmrLayers: React.FC<IDmrLayersProps> = ({e, b}) => {
  const h = e.Header;
  const t = e.Transport;
  const a = e.App;
  const renderHeader = () => {
    if (h) {
      return (
        <>
          {h.Format} · SAP {h.SAP} {h.Service}
          <br />
          {h.Source} → {h.Group ? "Group " : ""}
          {h.Destination} · {h.Blocks} blocks {h.Detail}{" "}
          {h.Sequence !== undefined && "SSN " + h.Sequence}{" "}
          {h.FSN !== undefined && "FSN " + h.FSN}
        </>
      );
    }
    if (e.Voice) {
      return (
        <>
          Radio {e.Voice.Source} → {e.Voice.Group ? "TG" : "Radio"}{" "}
          {e.Voice.Target}
        </>
      );
    }
    return "—";
  };

  return (
    <div className="dmr-layer" data-testid="dmr-layers">
      <div className="ais-detail-readings">
        <div>
          <span>
            RF burst · {receiveUTC(b.referenceTime, e.At) ?? time(e, b)}
          </span>
          <strong>
            {mhz(e.Frequency ?? b.frequency)} MHz · TS {e.Slot || "?"} · CC{" "}
            {e.Color ?? "—"}
            <br />
            {e.Burst} · sync distance {e.SyncDistance} · {e.Errors} corrected
          </strong>
        </div>
        <div>
          <span>
            {e.Voice && !h ? "Voice" : "DMR data"} ·{" "}
            {e.State === "verified" ? "CRC verified" : eventLabel(e.State)}
          </span>
          <strong>{renderHeader()}</strong>
        </div>
        <div>
          <span>Transport</span>
          <strong>
            {t ? (
              <>
                {t.Kind} {t.ID !== undefined && "· ID " + t.ID}{" "}
                {t.Protocol !== undefined && "· IP protocol " + t.Protocol}
                <br />
                {t.Source ?? "?"}
                {t.SourcePort !== undefined && ":" + t.SourcePort} →{" "}
                {t.Destination ?? "?"}
                {t.DestinationPort !== undefined && ":" + t.DestinationPort}
                <br />
                {t.Compression} {t.Integrity}
              </>
            ) : (
              "—"
            )}
          </strong>
        </div>
        <div>
          <span>Application · {a?.Confidence ?? "—"}</span>
          <strong>
            {a ? (
              <>
                {a.Protocol} {a.Message}
                <br />
                {a.Evidence} {a.Note}
              </>
            ) : (
              "—"
            )}
          </strong>
        </div>
      </div>
      {e.Reason && <p className="caption">{e.Reason}</p>}
      {e.State === "clear" && (
        <p className="caption">
          Voice frames received without a recognized privacy or protection
          indicator.
        </p>
      )}
      <details>
        <Summary>Diagnostic fields</Summary>
        <pre>{JSON.stringify(diagnostic(e, b.referenceTime), null, 2)}</pre>
      </details>
    </div>
  );
};

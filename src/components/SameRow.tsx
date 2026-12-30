import {Summary} from "./Summary";
import {memo} from "react";
import type {SameRecord} from "../same/model";
import {verified, local} from "./same-display";

interface ISameRowProps {
  record: SameRecord;
}

export const SameRow: React.FC<ISameRowProps> = memo<ISameRowProps>(
  ({record: r}) => {
    const h = r.header;
    const sourceName =
      r.source === "generated"
        ? "Test audio"
        : r.stream.replace(/@audio$/, "").replace(/^Audio file: /, "");
    const alertTitle = () => {
      if (h) {
        return `${h.event} · ${h.eventName}`;
      }
      if (r.kind === "eom") {
        return "NNNN · End of message";
      }
      if (r.kind === "tone") {
        if (r.tone === "noaa1050") {
          return "NOAA · 1050 Hz tone";
        }
        return "EAS · 853 + 960 Hz tones";
      }
      if (r.kind === "rejected") {
        return "Decoder rejection";
      }
      return "Unverified header";
    };
    const sourceLabel = () => {
      if (r.source === "test" || r.source === "generated") {
        return "GENERATED";
      }
      if (r.source === "replay") {
        return "IQ replay";
      }
      if (r.source === "file") {
        return "Audio file";
      }
      return "Live";
    };
    const eventLabel = () => {
      if (r.kind === "tone") {
        if (r.active) {
          return "Last observed active";
        }
        return "Ended";
      }
      if (r.kind === "eom") {
        if (r.verification === "recovered") {
          return "Recovered EOM marker";
        }
        if (r.observations >= 2) {
          return "Repeated EOM markers";
        }
        return "EOM marker observed";
      }
      return verified(r);
    };

    return (
      <tr
        className={`same-${h?.category ?? "unknown"} ${["single", "unverified"].includes(r.verification) ? "same-unconfirmed" : ""}`}
        data-testid="same-record"
      >
        <td>
          <strong>{alertTitle()}</strong>
          <br />
          <span className="caption">
            {r.frequency ? `${(r.frequency / 1e6).toFixed(4)} MHz` : sourceName}{" "}
            · {sourceLabel()}
          </span>
        </td>
        <td>
          <span className="chip">{eventLabel()}</span>
          <br />
          <span className="caption">
            {r.kind === "tone"
              ? `${r.active ? "At least " : ""}${r.duration?.toFixed(2)} s observed`
              : `${r.observations} burst${r.observations === 1 ? "" : "s"}`}
            {r.retransmissions ? ` · ${r.retransmissions} retransmissions` : ""}
            {r.ended ? " · EOM received" : ""}
          </span>
        </td>
        <td>
          <details>
            <Summary>Details · {local(r.received)}</Summary>
            {h && (
              <dl className="same-fields">
                <div>
                  <dt>Originator</dt>
                  <dd>
                    {h.originator} · {h.originatorName}
                  </dd>
                </div>
                <div>
                  <dt>Affected areas</dt>
                  <dd>
                    {h.locations.map((a, n) => (
                      <span className="same-area" key={`${a.code}-${n}`}>
                        {a.code} · {a.name}
                        {!a.known ? " · Unrecognized code" : ""}
                      </span>
                    ))}
                  </dd>
                </div>
                <div>
                  <dt>Issued · UTC</dt>
                  <dd>{h.issued.replace("T", " ").replace(".000Z", " UTC")}</dd>
                </div>
                <div>
                  <dt>Issued · local</dt>
                  <dd>{local(h.issued)}</dd>
                </div>
                <div>
                  <dt>Message purge · UTC</dt>
                  <dd>
                    {h.expires.replace("T", " ").replace(".000Z", " UTC")} ·{" "}
                    {h.durationMinutes} min from issue
                  </dd>
                </div>
                <div>
                  <dt>Message purge · local</dt>
                  <dd>{local(h.expires)}</dd>
                </div>
                <div>
                  <dt>Year</dt>
                  <dd>
                    {h.inferredYear} · inferred from capture reference; absent
                    from SAME
                  </dd>
                </div>
                <div>
                  <dt>Sender</dt>
                  <dd>
                    <code>{h.sender}</code>
                  </dd>
                </div>
                <div>
                  <dt>Decoded header</dt>
                  <dd>
                    <code>{h.raw}</code>
                  </dd>
                </div>
              </dl>
            )}
            <p className="caption">
              Received {r.received} · source offset {r.seconds.toFixed(3)} s ·
              last reception {r.lastReceived}
            </p>
            {r.ended && (
              <p className="caption">
                Message terminated at {r.ended}. EOM identifies the latest
                message on this stream; it carries no alert ID.
              </p>
            )}
            {r.tone && (
              <p className="caption">
                Observed duration {r.active ? "at least " : ""}
                {r.duration?.toFixed(2)} s · window resolution ±40 ms. Tone
                observations are independent of header verification.
              </p>
            )}
            {r.reason && <p className="caption">{r.reason}</p>}
            {r.voted !== undefined && (
              <p className="caption">
                Combiner: {r.voted} bytes used three-way voting; {r.errors} bit
                disagreements. Agreement is not authentication.
              </p>
            )}
            {r.raw.length > 0 && (
              <>
                <span className="field-label">
                  Raw received bursts · escaped control bytes
                </span>
                <pre>{r.raw.map((s) => JSON.stringify(s)).join("\n")}</pre>
              </>
            )}
          </details>
        </td>
      </tr>
    );
  }
);

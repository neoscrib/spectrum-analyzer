import {Summary} from "./Summary";
import {displayValue} from "./display-value";
import {field, type AdsbBatch, type Aircraft} from "../adsb/model";
import {methods, formatAdsbNumber} from "./adsb-format";

const emergency = [
  "None",
  "General emergency",
  "Lifeguard / medical",
  "Minimum fuel",
  "No communications",
  "Unlawful interference",
  "Downed aircraft",
  "Reserved"
];
interface IAdsbDetailsProps {
  chosen: Aircraft;
  now: number;
  batch: AdsbBatch | null;
}

export const AdsbDetails: React.FC<IAdsbDetailsProps> = ({
  chosen,
  now,
  batch
}) => {
  return (
    <section className="adsb-details" aria-label="Selected aircraft details">
      <h3>
        {chosen.address} ·{" "}
        {field(chosen, "callsign", now)?.trim() || "Callsign unavailable"}
      </h3>
      <p className="caption">
        Last reception:{" "}
        {batch?.referenceTime
          ? new Date(
              Date.parse(batch.referenceTime) + chosen.lastSeen * 1000
            ).toISOString()
          : `${chosen.lastSeen.toFixed(6)} s into recording`}{" "}
        · host/capture reference, not a hardware timestamp.
      </p>
      <p className="caption">
        {chosen.icao ? "ICAO address" : "Non-ICAO / rebroadcast identity"} ·
        source {chosen.source} · address type {chosen.addressType} ·{" "}
        {formatAdsbNumber(chosen.signal, 1)} dBFS · {chosen.messages} messages /{" "}
        {chosen.corrected} corrected · {chosen.positionRejected} rejected
        positions
      </p>
      <p>
        {chosen.position
          ? `${chosen.position.lat.toFixed(5)}°, ${chosen.position.lon.toFixed(5)}° · ${methods[chosen.position.method]} · ${Math.max(0, now - chosen.position.at).toFixed(1)} s old${now - chosen.position.at > 15 ? " · STALE" : ""}`
          : "Position unavailable: waiting for a compatible CPR pair or an eligible local reference."}
      </p>
      <dl className="adsb-fields">
        {Object.entries(chosen.fields).map(([key, item]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>
              {key === "emergency"
                ? (emergency[Number(item?.value)] ?? "Unknown")
                : displayValue(item?.value)}{" "}
              <small>
                · {Math.max(0, now - item!.at).toFixed(1)} s old
                {field(chosen, key as keyof typeof chosen.fields, now) ===
                undefined
                  ? " · stale"
                  : ""}
              </small>
            </dd>
          </div>
        ))}
      </dl>
      <details>
        <Summary>Recent raw Mode S frames · latest 12</Summary>
        {[...chosen.recent].reverse().map((m, i) => {
          const integrityLabel = () => {
            if (m.corrected) {
              return `${m.corrected}-bit corrected`;
            }
            if (m.df === 17 || m.df === 18) {
              return "Clean CRC";
            }
            if (m.df === 11) {
              return "Parity / interrogator";
            }
            return "Address parity · known ICAO";
          };
          return (
            <div className="adsb-raw" key={`${m.seconds}-${i}`}>
              <code>{m.hex}</code>
              <small>
                {" "}
                DF{m.df} · type {m.typeCode}/{m.subtype} · {integrityLabel()} ·{" "}
                {m.seconds.toFixed(6)} s
              </small>
              {m.corrected > 0 && <code>Received: {m.original}</code>}
              <pre>{JSON.stringify(m, null, 2)}</pre>
            </div>
          );
        })}
      </details>
    </section>
  );
};

import {Summary} from "./Summary";
import type {AisMessage, Vessel} from "../ais/model";
import type {useAisVessels} from "./useAisVessels";
import {formatAisNumber} from "./ais-format";

interface IAisVesselDetailsProps {
  vessel: Vessel;
  setMessage: React.Dispatch<React.SetStateAction<AisMessage | null>>;
  view: Pick<ReturnType<typeof useAisVessels>, "field" | "location">;
}

export const AisVesselDetails: React.FC<IAisVesselDetailsProps> = ({
  vessel,
  setMessage,
  view
}) => {
  const {field, location} = view;
  const accuracyLabel = () => {
    if (!vessel) {
      return "—";
    }
    if (field(vessel, "accuracy") == null) {
      return "—";
    }
    if (field(vessel, "accuracy")) {
      return "≤10 m reported";
    }
    return ">10 m reported";
  };
  const raimLabel = () => {
    if (!vessel) {
      return "—";
    }
    if (field(vessel, "raim") == null) {
      return "—";
    }
    if (field(vessel, "raim")) {
      return "In use";
    }
    return "Not in use";
  };

  return (
    <details className="ais-details" open>
      <Summary>Selected · {field(vessel, "name") ?? vessel.mmsi}</Summary>
      <div className="ais-detail-readings">
        {Object.entries({
          MMSI: vessel.mmsi,
          Kind: vessel.kind,
          Callsign: field(vessel, "callsign") ?? "—",
          IMO: field(vessel, "imo") ?? "—",
          Position: location(vessel)
            ? `${location(vessel)!.lat.toFixed(6)}, ${location(vessel)!.lon.toFixed(6)}`
            : "No current position",
          Heading: field(vessel, "heading") ?? "—",
          "Rate of turn":
            field(vessel, "rot") ?? field(vessel, "rotIndicator") ?? "—",
          Dimensions: field(vessel, "dimensions")
            ? JSON.stringify(field(vessel, "dimensions"))
            : "—",
          ETA: field(vessel, "eta")
            ? JSON.stringify(field(vessel, "eta"))
            : "—",
          "Position accuracy": accuracyLabel(),
          RAIM: raimLabel(),
          Channel: vessel.channel,
          "Signal (filtered IQ)": `${formatAisNumber(vessel.signalDbfs)} dBFS`,
          Messages: vessel.messages,
          "First / last seen": `${vessel.firstSeen.toFixed(3)} / ${vessel.lastSeen.toFixed(3)} s`
        }).map(([key, value]) => (
          <div key={key}>
            <span>{key}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <p className="caption">
        Field reception times are retained in the JSON export. Missing,
        unavailable and expired values are not filled from external databases.
      </p>
      <div className="ais-toolbar">
        {vessel.recent
          .slice()
          .reverse()
          .map((m, i) => (
            <button
              className="button"
              key={`${m.sample}:${i}`}
              onClick={() => setMessage(m)}
            >
              Type {m.type} · {m.seconds.toFixed(3)} s
            </button>
          ))}
      </div>
    </details>
  );
};

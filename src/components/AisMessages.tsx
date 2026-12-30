import {Summary} from "./Summary";
import type {AisBatch, AisMessage, AisOptions} from "../ais/model";
import {aisNmea} from "../ais/parse";
import {download} from "../meteor/iq";
import {formatAisNumber} from "./ais-format";

interface IAisMessagesProps {
  b: AisBatch | null;
  o: AisOptions;
  setMessage: React.Dispatch<React.SetStateAction<AisMessage | null>>;
  message: AisMessage | null;
}

export const AisMessages: React.FC<IAisMessagesProps> = ({
  b,
  o,
  setMessage,
  message
}) => {
  const exportMessages = (nmea: boolean) => {
    if (!b) {
      return;
    }
    const text = nmea
      ? b.messages.flatMap((m, i) => aisNmea(m, i)).join("\r\n") + "\r\n"
      : JSON.stringify(
          {receiver: "Spectrum AIS", version: 1, options: o, ...b},
          null,
          2
        );
    download(
      new Blob([text], {type: nmea ? "text/plain" : "application/json"}),
      nmea ? "ais-messages.nmea" : "ais-reception.json"
    );
  };

  return (
    <>
      <details className="ais-details">
        <Summary>
          Raw messages · last {b?.messages.length ?? 0} / 128 retained
        </Summary>
        <div className="ais-table-scroll">
          <table className="ais-table" data-testid="ais-messages">
            <thead>
              <tr>
                <th>Time</th>
                <th>Channel</th>
                <th>MMSI</th>
                <th>Type</th>
                <th>Signal</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {b?.messages
                .slice()
                .reverse()
                .map((m, i) => {
                  const messageStatus = () => {
                    if (m.valid) {
                      if (m.supported) {
                        return "Parsed · FCS valid";
                      }
                      return "Raw · FCS valid";
                    }
                    return "Malformed · FCS valid";
                  };
                  return (
                    <tr
                      key={`${m.channel}:${m.sample}:${i}`}
                      onClick={() => setMessage(m)}
                    >
                      <td>
                        <button
                          className="ais-mmsi"
                          onClick={() => setMessage(m)}
                        >
                          {m.seconds.toFixed(3)} s
                        </button>
                      </td>
                      <td>{m.channel}</td>
                      <td>{m.mmsi}</td>
                      <td>
                        {m.type} · {m.description}
                      </td>
                      <td>{formatAisNumber(m.signalDbfs)} dBFS</td>
                      <td>{messageStatus()}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </details>
      {message && (
        <details
          className="ais-details ais-message"
          open
          data-testid="ais-message-inspector"
        >
          <Summary>
            Message · type {message.type} · MMSI {message.mmsi} ·{" "}
            {message.channel}
          </Summary>
          <p className="caption">
            Sample {message.sample.toLocaleString()} ·{" "}
            {message.seconds.toFixed(9)} s into stream
            {b?.referenceTime
              ? ` · ${new Date(Date.parse(b.referenceTime) + message.seconds * 1000).toISOString()}`
              : ""}{" "}
            · {message.bits} payload bits · FCS {message.fcsHex} valid.
            Timestamp is the observed decoder-end sample, including filter
            latency.
          </p>
          <h3>Raw payload hex</h3>
          <pre>{message.hex.match(/.{1,2}/g)?.join(" ")}</pre>
          <details>
            <Summary>Raw payload bits</Summary>
            <pre>
              {message.hex
                .match(/../g)
                ?.map((x) => parseInt(x, 16).toString(2).padStart(8, "0"))
                .join("")}
            </pre>
          </details>
          <h3>Parsed fields</h3>
          <pre>{JSON.stringify(message.data, null, 2)}</pre>
          {message.warnings.length > 0 && (
            <p className="caption">{message.warnings.join(" · ")}</p>
          )}
          <h3>NMEA VDM</h3>
          <pre>{aisNmea(message).join("\n")}</pre>
        </details>
      )}
      <div className="ais-toolbar">
        <button
          className="button"
          disabled={!b?.messages.length}
          onClick={() => exportMessages(false)}
        >
          Export AIS JSON
        </button>
        <button
          className="button"
          disabled={!b?.messages.length}
          onClick={() => exportMessages(true)}
        >
          Export AIS NMEA
        </button>
      </div>{" "}
    </>
  );
};

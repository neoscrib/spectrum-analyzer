import {memo, useState} from "react";
import {eventLabel, type DmrEvent, type DmrBatch} from "../dmr/model";
import {mhz, time} from "./dmr-format";
import {DmrLayers} from "./DmrLayers";

interface IDmrInspectorProps {
  b: DmrBatch;
}

export const DmrInspector: React.FC<IDmrInspectorProps> =
  memo<IDmrInspectorProps>(({b}) => {
    const [pick, setPick] = useState<string | null>(null);
    const [all, setAll] = useState(false);
    const [query, setQuery] = useState("");
    const showFrequency = b.capacity?.following || !!b.monitoredHz;
    const events = b.events
      .filter(
        (e) =>
          (all ||
            !["burst", "orphan", "header", "block", "clear"].includes(
              e.State
            )) &&
          (!query ||
            [
              e.Burst,
              e.Control && "Capacity Plus " + e.Control.Kind,
              e.State,
              eventLabel(e.State),
              e.Voice?.Source,
              e.Voice?.Target,
              e.Header?.Source,
              e.Header?.Destination,
              e.Header?.Format,
              e.App?.Protocol,
              e.App?.Message,
              e.Transport?.Kind,
              e.Reason
            ]
              .join(" ")
              .toLowerCase()
              .includes(query.toLowerCase()))
      )
      .reverse();
    const key = (e: DmrEvent) =>
      [e.At, e.Frequency, e.Slot, e.State, e.Header?.Source].join("-");
    const chosen = events.find((e) => key(e) === pick) ?? events[0];

    return (
      <>
        <div className="ais-toolbar ais-filter">
          <label>
            Filter packets
            <input
              type="search"
              value={query}
              placeholder="Protocol, radio ID, state…"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => setAll(e.target.checked)}
            />
            Include RF bursts
          </label>
          <button
            className="button"
            disabled={pick === null}
            onClick={() => setPick(null)}
          >
            Follow latest
          </button>
        </div>
        {chosen ? (
          <>
            <DmrLayers e={chosen} b={b} />
            <div className="ais-table-scroll">
              <table className="ais-table" data-testid="dmr-events">
                <thead>
                  <tr>
                    {[
                      b.referenceTime ? "UTC" : "Elapsed",
                      ...(showFrequency ? ["MHz"] : []),
                      "TS / CC",
                      "Burst",
                      "DMR data",
                      "SAP",
                      "From → To",
                      "State",
                      "Transport",
                      "Application",
                      "Confidence"
                    ].map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => {
                    const addresses = () => {
                      if (e.Header) {
                        return e.Header.Source + " → " + e.Header.Destination;
                      }
                      if (e.Voice) {
                        return (
                          e.Voice.Source +
                          " → " +
                          (e.Voice.Group ? "TG " : "") +
                          e.Voice.Target
                        );
                      }
                      return "—";
                    };
                    return (
                      <tr
                        key={key(e)}
                        className={chosen === e ? "selected" : ""}
                        onClick={() => setPick(key(e))}
                      >
                        <td>
                          <button className="ais-mmsi">{time(e, b)}</button>
                        </td>
                        {showFrequency && (
                          <td>{mhz(e.Frequency ?? b.frequency)}</td>
                        )}
                        <td>
                          {e.Slot || "?"} / {e.Color ?? "—"}
                        </td>
                        <td>
                          {e.Control
                            ? "Capacity Plus · " + e.Control.Kind
                            : e.Burst}
                        </td>
                        <td>{e.Header?.Format ?? "—"}</td>
                        <td>{e.Header?.SAP ?? "—"}</td>
                        <td>{addresses()}</td>
                        <td title={e.Reason}>
                          {eventLabel(e.State)}
                          {e.Reason && " · See details"}
                        </td>
                        <td>{e.Transport?.Kind ?? "—"}</td>
                        <td>{e.App?.Protocol ?? "—"}</td>
                        <td>{e.App?.Confidence ?? "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="caption">
            No matching packets. Include RF bursts to see headers, partial
            blocks and other channel activity.
          </p>
        )}
      </>
    );
  });

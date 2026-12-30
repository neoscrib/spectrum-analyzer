import {Summary} from "./Summary";
import {useMemo, useState} from "react";
import type {SameRecord} from "../same/model";
import {matchesFilters} from "../same/history";
import {download} from "../meteor/iq";
import {SameRow} from "./SameRow";

interface ISameAlertHistoryProps {
  records: SameRecord[];
  expanded: boolean;
  setExpanded: React.Dispatch<React.SetStateAction<boolean>>;
}

export const SameAlertHistory: React.FC<ISameAlertHistoryProps> = ({
  records,
  expanded,
  setExpanded
}) => {
  const [areas, setAreas] = useState("");
  const [eventFilter, setEventFilter] = useState("");
  const areaCodes = useMemo(
    () => areas.split(/[\s,]+/).filter(Boolean),
    [areas]
  );
  const eventCodes = useMemo(
    () =>
      eventFilter
        .toUpperCase()
        .split(/[\s,]+/)
        .filter(Boolean),
    [eventFilter]
  );
  let filterError;
  if (areaCodes.some((v) => !/^\d{6}$/.test(v))) {
    filterError = "Use six-digit SAME area codes, separated by commas.";
  } else if (eventCodes.some((v) => !/^[A-Z]{3}$/.test(v))) {
    filterError = "Use three-letter event codes, separated by commas.";
  } else {
    filterError = "";
  }
  const filtered = useMemo(
    () =>
      filterError
        ? []
        : records.filter((r) => matchesFilters(r, areaCodes, eventCodes)),
    [records, areaCodes, eventCodes, filterError]
  );

  return (
    <details
      open={expanded}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <Summary>Alert history · {records.length} records</Summary>
      <p className="caption">
        Message purge is not the end of the hazard. SAME has no checksum or
        authentication. A single header is unconfirmed; repeated agreement and
        recovered messages are labeled separately. No automatic notifications or
        playback changes.
      </p>
      <div className="same-filters">
        <label>
          Geographic areas
          <input
            aria-label="SAME geographic filter"
            value={areas}
            placeholder="027065, 027095"
            onChange={(e) => setAreas(e.target.value)}
          />
        </label>
        <label>
          Event codes
          <input
            aria-label="SAME event filter"
            value={eventFilter}
            placeholder="TOR, SVR, RWT"
            onChange={(e) => setEventFilter(e.target.value)}
          />
        </label>
      </div>
      {filterError && <p role="status">{filterError}</p>}
      <p className="caption">
        {filtered.length} matching · latest 50 shown / 200 retained. Filters
        affect display only; state-wide and nationwide alerts match their
        covered counties.
      </p>
      <div className="same-table-wrap">
        <table className="same-table">
          <thead>
            <tr>
              <th>Event / signal</th>
              <th>Reception</th>
              <th>Metadata / raw data</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, 50).map((r) => (
              <SameRow key={r.id} record={r} />
            ))}
          </tbody>
        </table>
      </div>
      {!records.length && (
        <p className="caption">
          No SAME headers or attention tones received in this session.
        </p>
      )}
      <button
        className="button secondary"
        disabled={!records.length}
        onClick={() =>
          download(
            new Blob([JSON.stringify(records, null, 2)], {
              type: "application/json"
            }),
            "same-session.json"
          )
        }
      >
        Export SAME history
      </button>
    </details>
  );
};

import {channelMHz} from "./dmr-format";
import {
  slotOf,
  type CapacityPlan,
  type CapacityStatus,
  type Repeater,
  type Assignment
} from "../dmr/capacity";
import type {DmrBatch} from "../dmr/model";

interface IDmrTrunkStatusProps {
  plan: CapacityPlan | undefined;
  restRepeater: number | undefined;
  rest: number | undefined;
  c: CapacityStatus | undefined;
  active: boolean;
  following: boolean;
  labels: Repeater[];
  batch: DmrBatch | null;
  fixed: boolean;
  missing: Assignment[] | undefined;
}

export const DmrTrunkStatus: React.FC<IDmrTrunkStatusProps> = ({
  plan,
  restRepeater,
  rest,
  c,
  active,
  following,
  labels,
  batch,
  fixed,
  missing
}) => {
  const location = plan?.repeaters.find((r) => r.number === restRepeater);
  const unknown = rest && !location;
  const inside = (n: number) => c?.monitored.some((r) => r.number === n);
  let state;
  if (!active) {
    state = "Stopped";
  } else if (!c?.locked) {
    if (c?.searching) {
      state = "Searching";
    } else {
      state = "Listening";
    }
  } else if (!following) {
    state = "Detected";
  } else if (unknown) {
    state = "Missing frequency";
  } else if (inside(restRepeater!)) {
    state = "Following";
  } else {
    state = "Outside capture";
  }

  return (
    <>
      <div className="p25-playback-heading">
        <h3>Capacity Plus</h3>
        <span
          className="p25-call-state"
          data-state={
            state === "Following" || state === "Detected"
              ? "playing"
              : "receiving"
          }
        >
          {state}
        </span>
      </div>
      <div className="ais-detail-readings" data-testid="dmr-control">
        <div>
          <span>Site / color code</span>
          <strong>
            {c?.site ?? "—"} / {c?.color ?? plan?.color ?? "—"}
          </strong>
        </div>
        <div>
          <span>{c?.locked ? "Rest channel" : "Last rest channel"}</span>
          <strong>
            {rest
              ? "LSN " + rest + " · R" + restRepeater + " / TS" + slotOf(rest)
              : "—"}
          </strong>
        </div>
        <div>
          <span>Site status blocks</span>
          <strong>{c?.blocks ?? 0}</strong>
        </div>
        <div>
          <span>Last control on</span>
          <strong>{c?.heardOn ? channelMHz(c.heardOn) + " MHz" : "—"}</strong>
        </div>
      </div>
      {c?.moves && c.moves.length > 1 && (
        <p className="caption">
          Rest history ·{" "}
          {c.moves
            .slice()
            .reverse()
            .map((m) => "LSN " + m.rest)
            .join(" → ")}
        </p>
      )}
      {following && (
        <div className="dmr-map-list">
          {labels.map((r) => {
            const channelState = () => {
              if (!active) {
                return "Stopped";
              }
              if (inside(r.number)) {
                return "In capture";
              }
              return "Outside capture";
            };
            return (
              <div
                key={r.number}
                className={
                  c?.locked && r.number === restRepeater ? "is-rest" : ""
                }
              >
                <strong>
                  R{r.number} · {channelMHz(r.hz)} MHz
                </strong>
                <span>{channelState()}</span>
                {[r.number * 2 - 1, r.number * 2].map((lsn) => {
                  const a = c?.activity.find((x) => x.LSN === lsn);
                  const live =
                    active &&
                    batch?.calls?.find((v) => !v.End && v.Lane === lsn);
                  const slotLabel = () => {
                    if (c?.locked && rest === lsn) {
                      return "Rest";
                    }
                    if (live) {
                      return (live.Group ? "TG " : "Radio ") + live.Target;
                    }
                    if (a) {
                      return (a.Group ? "TG " : "Radio / data ") + a.Target;
                    }
                    return "—";
                  };
                  return (
                    <span key={lsn}>
                      LSN {lsn} · {slotLabel()}
                    </span>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
      {following && fixed && (
        <p className="caption">
          Fixed capture · following only repeaters inside this IQ window.
          Hardware tuning is paused.
        </p>
      )}
      {following && unknown && (
        <p className="caption">
          Add the downlink for R{restRepeater} to follow rest slot {rest}.
        </p>
      )}
      {following && !!missing?.length && (
        <p className="caption">
          Unmapped activity ·{" "}
          {missing
            .map(
              (a) =>
                "LSN " +
                a.LSN +
                " · " +
                (a.Group ? "TG " : "Radio / data ") +
                a.Target
            )
            .join(", ")}
        </p>
      )}
    </>
  );
};

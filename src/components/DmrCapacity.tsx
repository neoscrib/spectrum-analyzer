import {own} from "../own";
import {useState} from "react";
import {DmrDiscovery} from "./DmrDiscovery";
import {
  captureCenter,
  mapped,
  repeaterOf,
  slotOf,
  validatePlan,
  type CapacityPlan
} from "../dmr/capacity";
import type {DmrBatch, DmrOptions} from "../dmr/model";

const mhz = (v: number) => (v / 1e6).toFixed(6).replace(/0{1,2}$/, "");
const ids = Array.from({length: 8}, (_, i) => i + 1);
interface Props {
  receiver: import("../sources/model").ReceiverInfo;
  onAcquire: import("../dmr/discovery").AcquireSurvey;
  options: DmrOptions;
  channel: number;
  batch: DmrBatch | null;
  active: boolean;
  fixed: boolean;
  disabled: boolean;
  onApply: (
    o: DmrOptions,
    tune?: {center: number; channel: number}
  ) => Promise<boolean>;
}

export function DmrCapacity({
  receiver,
  onAcquire,
  options,
  channel,
  batch,
  active,
  fixed,
  disabled,
  onApply
}: Props) {
  const plan = options.capacity;
  const c = batch?.capacity;
  const [error, setError] = useState("");
  const following = mapped(plan, channel);
  const shown = following || !!c?.blocks || !!c?.rest;
  const rest = c?.rest;
  const restRepeater = rest && repeaterOf(rest);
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
  const labels = plan?.repeaters ?? [];
  const [draft, setDraft] = useState<Record<number, string>>(() =>
    Object.fromEntries(labels.map((r) => [r.number, mhz(r.hz)]))
  );
  const [color, setColor] = useState(plan?.color?.toString() ?? "");
  const [enabled, setEnabled] = useState(!!plan?.enabled);
  const inputs = ids
    .filter((n) => own(draft, n)?.trim())
    .map((number) => ({
      number,
      hz: Math.round(Number(own(draft, number)) * 1e6)
    }));
  const retune =
    enabled && !fixed && !inputs.some((r) => r.hz === channel) && inputs[0];
  const missing = c?.activity.filter(
    (a) => !labels.some((r) => r.number === repeaterOf(a.LSN))
  );
  return (
    <section aria-label="Capacity Plus trunking" className="dmr-capacity">
      {shown && (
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
                  ? "LSN " +
                    rest +
                    " · R" +
                    restRepeater +
                    " / TS" +
                    slotOf(rest)
                  : "—"}
              </strong>
            </div>
            <div>
              <span>Site status blocks</span>
              <strong>{c?.blocks ?? 0}</strong>
            </div>
            <div>
              <span>Last control on</span>
              <strong>{c?.heardOn ? mhz(c.heardOn) + " MHz" : "—"}</strong>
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
                      R{r.number} · {mhz(r.hz)} MHz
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
      )}
      {plan?.enabled && !following && (
        <p className="caption">
          Following paused · tune a mapped downlink to resume.
        </p>
      )}
      <details className="ais-details">
        <summary>
          Capacity Plus trunk following ·{" "}
          {following ? labels.length + " mapped" : "Off"}
        </summary>
        <DmrDiscovery
          receiver={receiver}
          channel={channel}
          live={active && !fixed}
          disabled={disabled}
          onAcquire={onAcquire}
          inputs={inputs}
          color={color}
          onUse={(items) => {
            setDraft({
              ...draft,
              ...Object.fromEntries(items.map((r) => [r.number, mhz(r.hz)]))
            });
            setColor(String(items[0].color));
            setEnabled(true);
            setError("");
          }}
        />
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const capacity: CapacityPlan = {
              enabled,
              color: color === "" ? null : Number(color),
              repeaters: inputs
            };
            try {
              validatePlan(capacity);
              if (retune) {
                const center = captureCenter(
                  capacity,
                  retune.hz,
                  undefined,
                  receiver
                );
                if (center === undefined) {
                  throw Error(
                    "The first mapped frequency is outside the tuning range."
                  );
                }
                setError("");
                await onApply(
                  {...options, capacity},
                  {center, channel: retune.hz}
                );
                return;
              }
              if (enabled && !mapped(capacity, channel)) {
                throw Error(
                  "Include the tuned decoder frequency in the map or tune a mapped downlink first."
                );
              }
              setError("");
              await onApply({...options, capacity});
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            }
          }}
        >
          <p className="caption">
            Enter known repeater downlinks in MHz. Each repeater carries two
            logical slots. Leave unknown frequencies blank. Follow all mapped
            channels in capture, then retune for calls and rest changes outside
            it. Each additional receiver uses more CPU.
          </p>
          <div className="ais-controls">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />{" "}
              Follow Capacity Plus
            </label>
            <label>
              Color code
              <input
                type="number"
                min="0"
                max="15"
                placeholder="Auto"
                value={color}
                onChange={(e) => setColor(e.target.value)}
              />
            </label>
          </div>
          <div className="ais-controls dmr-map-inputs">
            {ids.map((n) => (
              <label key={n}>
                R{n} · LSN {n * 2 - 1} / {n * 2}
                <input
                  type="number"
                  aria-label={"Repeater " + n + " downlink MHz"}
                  min="0.1"
                  max="7250"
                  step="0.000001"
                  placeholder="MHz"
                  value={own(draft, n) ?? ""}
                  onChange={(e) => setDraft({...draft, [n]: e.target.value})}
                />
              </label>
            ))}
          </div>
          <div className="ais-toolbar">
            {restRepeater &&
              c?.locked &&
              c.heardOn === channel &&
              !labels.some((r) => r.hz === channel) &&
              !own(draft, restRepeater) && (
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    setDraft({...draft, [restRepeater]: mhz(channel)});
                    setEnabled(true);
                    setColor(c.color?.toString() ?? "");
                  }}
                >
                  Use {mhz(channel)} for R{restRepeater}
                </button>
              )}
            <button className="button" disabled={disabled}>
              {retune
                ? "Tune " + mhz(retune.hz) + " MHz & apply channel plan"
                : "Apply channel plan"}
            </button>
            {error && <span role="alert">{error}</span>}
          </div>
          <p className="caption">
            Verify the mapping before applying. A beacon can announce a rest
            slot on a different repeater. Applying starts a new session.
          </p>
        </form>
      </details>
    </section>
  );
}

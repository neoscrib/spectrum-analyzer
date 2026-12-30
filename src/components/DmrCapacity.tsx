import {Summary} from "./Summary";
import type {ReceiverInfo} from "../sources/model";
import type {AcquireSurvey} from "../dmr/discovery";
import {channelMHz} from "./dmr-format";
import {own} from "../own";
import {useState} from "react";
import {DmrDiscovery} from "./DmrDiscovery";
import {
  captureCenter,
  mapped,
  repeaterOf,
  validatePlan,
  type CapacityPlan
} from "../dmr/capacity";
import type {DmrBatch, DmrOptions} from "../dmr/model";
import {DmrTrunkStatus} from "./DmrTrunkStatus";

const ids = Array.from({length: 8}, (_, i) => i + 1);
interface IDmrCapacityProps {
  receiver: ReceiverInfo;
  onAcquire: AcquireSurvey;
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

export const DmrCapacity: React.FC<IDmrCapacityProps> = ({
  receiver,
  onAcquire,
  options,
  channel,
  batch,
  active,
  fixed,
  disabled,
  onApply
}) => {
  const plan = options.capacity;
  const c = batch?.capacity;
  const [error, setError] = useState("");
  const following = mapped(plan, channel);
  const shown = following || !!c?.blocks || !!c?.rest;
  const rest = c?.rest;
  const restRepeater = rest && repeaterOf(rest);
  const labels = plan?.repeaters ?? [];
  const [draft, setDraft] = useState<Record<number, string>>(() =>
    Object.fromEntries(labels.map((r) => [r.number, channelMHz(r.hz)]))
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
        <DmrTrunkStatus
          plan={plan}
          restRepeater={restRepeater}
          rest={rest}
          c={c}
          active={active}
          following={following}
          labels={labels}
          batch={batch}
          fixed={fixed}
          missing={missing}
        />
      )}
      {plan?.enabled && !following && (
        <p className="caption">
          Following paused · tune a mapped downlink to resume.
        </p>
      )}
      <details className="ais-details">
        <Summary>
          Capacity Plus trunk following ·{" "}
          {following ? labels.length + " mapped" : "Off"}
        </Summary>
        <DmrDiscovery
          receiver={receiver}
          channel={channel}
          live={active && !fixed}
          disabled={disabled}
          onAcquire={onAcquire}
          inputs={inputs}
          color={color}
          onUse={(items) => {
            if (!items[0]) {
              return;
            }
            setDraft({
              ...draft,
              ...Object.fromEntries(
                items.map((r) => [r.number, channelMHz(r.hz)])
              )
            });
            setColor(String(items[0].color));
            setEnabled(true);
            setError("");
          }}
        />
        <form
          onSubmit={(e) =>
            void (async () => {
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
            })()
          }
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
                    setDraft({...draft, [restRepeater]: channelMHz(channel)});
                    setEnabled(true);
                    setColor(c.color?.toString() ?? "");
                  }}
                >
                  Use {channelMHz(channel)} for R{restRepeater}
                </button>
              )}
            <button className="button" disabled={disabled}>
              {retune
                ? "Tune " + channelMHz(retune.hz) + " MHz & apply channel plan"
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
};

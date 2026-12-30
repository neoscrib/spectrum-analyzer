import {CollapsibleSection, usePhoneLayout} from "./CollapsibleSection";
import {useEffect, useMemo, useRef, useState} from "react";
import {Crosshair, Plus, X} from "lucide-react";
import type {Settings} from "../model";
import type {ReceiverInfo} from "../sources/model";
import {
  normalizeRanges,
  planWindows,
  type Candidate
} from "../find-frequency/model";
import {
  FrequencySearch,
  initialSearch,
  type SearchPort,
  type SearchState
} from "../find-frequency/workflow";
const mhz = (hz: number) =>
  (hz / 1e6).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
const editable = (s: Settings, r: ReceiverInfo) => ({
  low: mhz(Math.max(r.minHz, s.center - s.span / 2)),
  high: mhz(Math.min(r.maxHz, s.center + s.span / 2))
});
export function FindFrequency({
  settings,
  receiver,
  live,
  disabled,
  onAcquire,
  onCandidates,
  onTune
}: {
  settings: Settings;
  receiver: ReceiverInfo;
  live: boolean;
  disabled: boolean;
  onAcquire: (gain: number) => SearchPort;
  onCandidates: (c: Candidate[]) => void;
  onTune: (c: Candidate) => Promise<void>;
}) {
  const phone = usePhoneLayout();
  const [phoneOpen, setPhoneOpen] = useState(true);
  const [desktopOpen, setDesktopOpen] = useState(false);
  const open = phone ? phoneOpen : desktopOpen;
  const setOpen = phone ? setPhoneOpen : setDesktopOpen;
  const [ranges, setRanges] = useState(() => [editable(settings, receiver)]);
  const [gain, setGain] = useState(
    settings.gain ??
      Math.max(receiver.gain.min, Math.min(receiver.gain.max, 25.4))
  );
  const [state, setState] = useState<SearchState>(initialSearch);
  const [problem, setProblem] = useState("");
  const [ending, setEnding] = useState(false);
  const runner = useRef<FrequencySearch | null>(null);
  const held = useRef(false);
  const callbacks = useRef({onCandidates, onAcquire, onTune});
  callbacks.current = {onCandidates, onAcquire, onTune};
  useEffect(() => {
    if (!live && held.current) {
      setProblem(
        "Receiver disconnected. The search stopped; reconnect before trying again."
      );
      void runner.current?.cancel().finally(() => {
        held.current = false;
      });
    }
  }, [live]);
  useEffect(
    () => () => {
      void runner.current?.cancel();
    },
    []
  );
  const publish = (s: SearchState) => {
    setState(s);
    callbacks.current.onCandidates(s.candidates);
    if (s.stage === "error" || s.stage === "canceled") {
      held.current = false;
    }
  };
  const searching = ["baseline", "discovery", "confirmation"].includes(
    state.stage
  );
  const locked = held.current;
  const estimate = useMemo(() => {
    try {
      const normalized = normalizeRanges(
        ranges.map((r) => ({
          low: Number(r.low) * 1e6,
          high: Number(r.high) * 1e6
        })),
        receiver.frequencyRanges ?? [[receiver.minHz, receiver.maxHz]]
      );
      const count = planWindows(
        normalized,
        Math.min(settings.sampleRate, receiver.nativeRate),
        receiver.frequencyRanges ?? [[receiver.minHz, receiver.maxHz]]
      ).length;
      const seconds = Math.ceil(count * (2 * 0.47 + 3 * 0.62));
      return `${count.toLocaleString()} overlapping tuning windows · at least ${seconds < 60 ? `${seconds} seconds` : `${Math.ceil(seconds / 60)} minutes`} for background and discovery, plus tuning time and confirmation.`;
    } catch {
      /* Report invalid input on submission. */
      return "";
    }
  }, [
    ranges,
    settings.sampleRate,
    receiver.nativeRate,
    receiver.minHz,
    receiver.maxHz,
    JSON.stringify(receiver.frequencyRanges)
  ]);
  function begin() {
    setProblem("");
    let acquired: SearchPort | undefined;
    try {
      const limits = receiver.frequencyRanges ?? [
        [receiver.minHz, receiver.maxHz]
      ];
      const selected = normalizeRanges(
        ranges.map((r) => ({
          low: Number(r.low) * 1e6,
          high: Number(r.high) * 1e6
        })),
        limits
      );
      planWindows(
        selected,
        Math.min(settings.sampleRate, receiver.nativeRate),
        limits
      );
      if (
        !Number.isFinite(gain) ||
        gain < receiver.gain.min ||
        gain > receiver.gain.max
      ) {
        throw Error("Choose a gain within the receiver’s supported limits.");
      }
      const fixedGain = Number(
        (
          receiver.gain.min +
          Math.round((gain - receiver.gain.min) / receiver.gain.step) *
            receiver.gain.step
        ).toFixed(6)
      );
      const port = (acquired = callbacks.current.onAcquire(
        Math.max(receiver.gain.min, Math.min(receiver.gain.max, fixedGain))
      ));
      held.current = true;
      runner.current = new FrequencySearch(
        {...settings, gain: fixedGain},
        receiver,
        selected,
        port,
        publish
      );
      void runner.current.baseline();
    } catch (error) {
      if (acquired) {
        void acquired
          .restore()
          .catch(() => {})
          .finally(() => {
            held.current = false;
          });
      }
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }
  async function cancel() {
    setEnding(true);
    try {
      await runner.current?.cancel();
      held.current = false;
      callbacks.current.onCandidates([]);
    } finally {
      setEnding(false);
    }
  }
  async function useCandidate(c: Candidate) {
    setEnding(true);
    try {
      await runner.current?.finish();
      held.current = false;
      await callbacks.current.onTune(c);
      callbacks.current.onCandidates([]);
      runner.current = null;
      setOpen(false);
      setState(initialSearch);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setEnding(false);
    }
  }
  return (
    <CollapsibleSection
      className="frequency-finder find-frequency-section panel"
      title="Find Frequency"
      aria-label="Find Frequency"
      mobileOnly={false}
      expanded={open}
      toggleDisabled={ending}
      header={
        <div className="panel-title">
          <h2>
            <Crosshair size={17} /> Find Frequency
          </h2>
        </div>
      }
      onExpandedChange={(next) => {
        if (next) {
          if (!held.current) {
            setRanges([editable(settings, receiver)]);
            setGain(
              settings.gain ??
                Math.max(receiver.gain.min, Math.min(receiver.gain.max, 25.4))
            );
          }
          setOpen(true);
        } else {
          if (held.current) {
            void cancel();
          } else {
            callbacks.current.onCandidates([]);
          }
          setOpen(false);
        }
      }}
    >
      <div id="find-frequency" className="find-panel">
        <div className="find-heading">
          <div>
            <p className="caption">
              Find a signal you can trigger or influence. No decoder or
              modulation selection needed.
            </p>
          </div>
          {locked && (
            <button
              className="button small"
              disabled={ending}
              onClick={() => void cancel()}
            >
              {ending ? "Restoring…" : "Cancel search"}
            </button>
          )}
        </div>
        <ol className="find-stages" aria-label="Search stages">
          {["Set up", "Background", "Discover", "Confirm", "Result"].map(
            (label, i) => {
              let active;
              if (
                state.stage === "setup" ||
                state.stage === "canceled" ||
                state.stage === "error"
              ) {
                active = 0;
              } else if (state.stage === "baseline") {
                active = 1;
              } else if (
                state.stage === "ready" ||
                state.stage === "discovery"
              ) {
                active = 2;
              } else if (
                state.stage === "shortlist" ||
                state.stage === "confirmation"
              ) {
                active = 3;
              } else {
                active = 4;
              }
              return (
                <li
                  key={label}
                  aria-current={active === i ? "step" : undefined}
                  className={active === i ? "active" : ""}
                >
                  {i + 1}. {label}
                </li>
              );
            }
          )}
        </ol>
        {!locked && (
          <>
            <p className="caption">
              Leave your device idle for the background scan. Wider searches
              take longer; brief signals may need repeated attempts. Reception
              and decoding pause during the search.
            </p>
            {ranges.map((range, i) => (
              <div className="find-range" key={i}>
                <label>
                  Start (MHz)
                  <input
                    aria-label={`Range ${i + 1} start MHz`}
                    type="number"
                    step="any"
                    value={range.low}
                    onChange={(e) =>
                      setRanges((old) =>
                        old.map((r, j) =>
                          j === i ? {...r, low: e.target.value} : r
                        )
                      )
                    }
                  />
                </label>
                <span>to</span>
                <label>
                  End (MHz)
                  <input
                    aria-label={`Range ${i + 1} end MHz`}
                    type="number"
                    step="any"
                    value={range.high}
                    onChange={(e) =>
                      setRanges((old) =>
                        old.map((r, j) =>
                          j === i ? {...r, high: e.target.value} : r
                        )
                      )
                    }
                  />
                </label>
                <button
                  className="icon-button"
                  aria-label={`Remove range ${i + 1}`}
                  disabled={ranges.length === 1}
                  onClick={() =>
                    setRanges((old) => old.filter((_, j) => i !== j))
                  }
                >
                  <X size={15} />
                </button>
              </div>
            ))}
            <div className="find-actions">
              <button
                className="button small"
                disabled={ranges.length >= 8}
                onClick={() =>
                  setRanges((r) => [...r, editable(settings, receiver)])
                }
              >
                <Plus size={14} /> Add range
              </button>
              <button
                className="button small"
                onClick={() => setRanges([editable(settings, receiver)])}
              >
                Use current view
              </button>
              <label className="find-gain">
                Fixed gain (dB)
                <input
                  aria-label="Search fixed gain dB"
                  type="number"
                  min={receiver.gain.min}
                  max={receiver.gain.max}
                  step={receiver.gain.step}
                  value={gain}
                  onChange={(e) => setGain(Number(e.target.value))}
                />
              </label>
            </div>
            <p className="caption">
              {estimate} Gain stays fixed for every stage. Cancel restores your
              previous tuning and gain, including auto gain.
            </p>
            {!live && (
              <p className="caption">
                Connect a receiver to begin. Generated decoder tests and IQ
                replay cannot be swept.
              </p>
            )}
            <button
              className="button primary"
              disabled={!live || disabled || ending}
              onClick={begin}
            >
              Measure background
            </button>
          </>
        )}
        {problem && (
          <p role="alert" className="warning-text">
            {problem}
          </p>
        )}
        {(locked || state.stage === "error" || state.stage === "canceled") && (
          <div className="find-status">
            <strong
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className={state.stage === "confirmation" ? "find-prompt" : ""}
            >
              {state.prompt}
            </strong>
            <p className="caption">{state.detail}</p>
            {searching && (
              <>
                <progress
                  aria-label="Search progress"
                  max={Math.max(1, state.total)}
                  value={state.completed}
                />
                <span className="caption">
                  {state.completed} / {state.total}{" "}
                  {state.stage === "confirmation"
                    ? "observed intervals"
                    : "windows"}
                </span>
              </>
            )}
            {state.clipping > 1 && (
              <p className="warning-text">
                IQ clipping reached {state.clipping.toFixed(1)}%. Strong signals
                can create false peaks. Reduce gain and measure background
                again.
              </p>
            )}
          </div>
        )}
        {locked && (
          <div className="find-actions">
            {state.stage === "ready" && (
              <button
                className="button primary"
                onClick={() => void runner.current?.discover()}
              >
                Start discovery
              </button>
            )}
            {state.stage === "shortlist" && (
              <button
                className="button primary"
                onClick={() => void runner.current?.confirm()}
              >
                Confirm candidates
              </button>
            )}
            {state.stage === "confirmation" && (
              <button
                className="button small"
                onClick={() => runner.current?.skipCandidate()}
              >
                Skip this candidate
              </button>
            )}
            {(state.stage === "shortlist" || state.stage === "results") && (
              <button
                className="button small"
                onClick={() => void runner.current?.discover()}
              >
                Repeat discovery
              </button>
            )}
            {state.stage === "results" && (
              <button
                className="button small"
                onClick={() =>
                  void cancel().then(() => {
                    setState(initialSearch);
                    runner.current = null;
                    callbacks.current.onCandidates([]);
                  })
                }
              >
                Adjust ranges
              </button>
            )}
          </div>
        )}
        {state.candidates.length > 0 && (
          <div
            className="find-table-wrap"
            role="region"
            aria-label="Frequency candidates"
            tabIndex={0}
          >
            <table className="find-table">
              <thead>
                <tr>
                  <th>Candidate / estimated width</th>
                  <th>Discovery evidence</th>
                  <th>Confirmation evidence</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {state.candidates.map((c, i) => {
                  const confirmationLabel = () => {
                    if (c.confirmed) {
                      return "Follows prompts";
                    }
                    if (c.triggerTrials) {
                      return "Unconfirmed";
                    }
                    return "Not tested";
                  };
                  const stabilityLabel = () => {
                    if (c.stableFrequency === true) {
                      return "Same absolute frequency at both tuner positions.";
                    }
                    if (c.stableFrequency === false) {
                      return "Peak shifted with the tuner; may be an artifact.";
                    }
                    return "Offset frequency check incomplete.";
                  };
                  return (
                    <tr
                      key={c.id}
                      className={state.currentId === c.id ? "observing" : ""}
                    >
                      <td>
                        <strong>
                          {i + 1}. {mhz(c.frequency)} MHz
                        </strong>
                        <small>
                          ~{(c.bandwidth / 1000).toFixed(1)} kHz observed
                        </small>
                      </td>
                      <td>
                        +{c.riseDb.toFixed(1)} dB peak vs. background
                        <small>
                          Changed in {c.activeVisits} of {c.visits} dwells
                        </small>
                      </td>
                      <td>
                        <span
                          className={`find-badge ${c.confirmed ? "confirmed" : ""}`}
                        >
                          {confirmationLabel()}
                        </span>
                        {c.triggerTrials > 0 && (
                          <>
                            <small>
                              Detected after {c.triggerHits} of{" "}
                              {c.triggerTrials} trigger prompts and during{" "}
                              {c.idleHits} of {c.idleTrials} idle intervals.
                            </small>
                            <small>{stabilityLabel()}</small>
                          </>
                        )}
                      </td>
                      <td>
                        <button
                          className="button small"
                          disabled={searching || ending || !live}
                          onClick={() => void useCandidate(c)}
                        >
                          Use frequency
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="caption">
              Up to 8 candidates · estimated frequencies and threshold widths
              depend on FFT resolution ({Math.round(settings.sampleRate / 2048)}{" "}
              Hz/bin), signal strength, and receiver calibration.{" "}
              {runner.current &&
                runner.current.evidence.binHz > settings.sampleRate / 2048 &&
                `This wide search groups measurements into ${Math.round(runner.current.evidence.binHz).toLocaleString()} Hz cells while retaining peak frequencies. `}
              Confirmation indicates correlation with your actions.
            </p>
          </div>
        )}
      </div>
    </CollapsibleSection>
  );
}

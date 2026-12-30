import {CollapsibleSection} from "./CollapsibleSection";
import {usePhoneLayout} from "./usePhoneLayout";
import {useState} from "react";
import {Crosshair} from "lucide-react";
import type {Settings} from "../model";
import type {ReceiverInfo} from "../sources/model";
import type {Candidate} from "../find-frequency/model";
import {initialSearch, type SearchPort} from "../find-frequency/workflow";
import {editable} from "./search-range";
import {SearchSetup} from "./SearchSetup";
import {SearchResults} from "./SearchResults";
import {SearchStages} from "./SearchStages";
import {useFrequencySearch} from "./useFrequencySearch";

interface IFindFrequencyProps {
  settings: Settings;
  receiver: ReceiverInfo;
  live: boolean;
  disabled: boolean;
  onAcquire: (gain: number) => SearchPort;
  onCandidates: (c: Candidate[]) => void;
  onTune: (c: Candidate) => Promise<void>;
}

export const FindFrequency: React.FC<IFindFrequencyProps> = ({
  settings,
  receiver,
  live,
  disabled,
  onAcquire,
  onCandidates,
  onTune
}) => {
  const phone = usePhoneLayout();
  const [phoneOpen, setPhoneOpen] = useState(true);
  const [desktopOpen, setDesktopOpen] = useState(false);
  const open = phone ? phoneOpen : desktopOpen;
  const setOpen = phone ? setPhoneOpen : setDesktopOpen;
  const {
    ending,
    held,
    setRanges,
    setGain,
    cancel,
    callbacks,
    locked,
    state,
    ranges,
    gain,
    estimate,
    begin,
    problem,
    searching,
    runner,
    setState,
    tuneCandidate
  } = useFrequencySearch({
    settings,
    receiver,
    onCandidates,
    onAcquire,
    onTune,
    live,
    setOpen
  });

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
        <SearchStages state={state} />
        {!locked && (
          <SearchSetup
            ranges={ranges}
            setRanges={setRanges}
            settings={settings}
            receiver={receiver}
            gain={gain}
            setGain={setGain}
            estimate={estimate}
            live={live}
            disabled={disabled}
            ending={ending}
            begin={begin}
          />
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
          <SearchResults
            state={state}
            searching={searching}
            ending={ending}
            live={live}
            tuneCandidate={tuneCandidate}
            settings={settings}
            runner={runner}
          />
        )}
      </div>
    </CollapsibleSection>
  );
};

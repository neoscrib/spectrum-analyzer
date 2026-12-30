import {Plus, X} from "lucide-react";
import type {Settings} from "../model";
import type {ReceiverInfo} from "../sources/model";
import {editable} from "./search-range";

interface ISearchSetupProps {
  ranges: {low: string; high: string}[];
  setRanges: React.Dispatch<
    React.SetStateAction<{low: string; high: string}[]>
  >;
  settings: Settings;
  receiver: ReceiverInfo;
  gain: number;
  setGain: React.Dispatch<React.SetStateAction<number>>;
  estimate: string;
  live: boolean;
  disabled: boolean;
  ending: boolean;
  begin: () => void;
}

export const SearchSetup: React.FC<ISearchSetupProps> = ({
  ranges,
  setRanges,
  settings,
  receiver,
  gain,
  setGain,
  estimate,
  live,
  disabled,
  ending,
  begin
}) => {
  return (
    <>
      <p className="caption">
        Leave your device idle for the background scan. Wider searches take
        longer; brief signals may need repeated attempts. Reception and decoding
        pause during the search.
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
                  old.map((r, j) => (j === i ? {...r, low: e.target.value} : r))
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
            onClick={() => setRanges((old) => old.filter((_, j) => i !== j))}
          >
            <X size={15} />
          </button>
        </div>
      ))}
      <div className="find-actions">
        <button
          className="button small"
          disabled={ranges.length >= 8}
          onClick={() => setRanges((r) => [...r, editable(settings, receiver)])}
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
          Connect a receiver to begin. Generated decoder tests and IQ replay
          cannot be swept.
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
  );
};

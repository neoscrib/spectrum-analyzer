import {suggestionKey} from "./dmr-format";
import type {Repeater} from "../dmr/capacity";
import type {Suggestion} from "../dmr/discovery";

interface IDmrSurveyActionsProps {
  suggestions: Suggestion[];
  selected: string[];
  color: string;
  inputs: Repeater[];
  disabled: boolean;
  running: boolean;
  onUse: (items: Suggestion[]) => void;
  setSelected: React.Dispatch<React.SetStateAction<string[]>>;
  setMessage: React.Dispatch<React.SetStateAction<string>>;
}

export const DmrSurveyActions: React.FC<IDmrSurveyActionsProps> = ({
  suggestions,
  selected,
  color,
  inputs,
  disabled,
  running,
  onUse,
  setSelected,
  setMessage
}) => {
  const chosen = suggestions.filter((r) => selected.includes(suggestionKey(r)));
  const conflict =
    !!chosen.length &&
    chosen.some(
      (r) =>
        r.color !== chosen[0]?.color ||
        (color !== "" && r.color !== Number(color)) ||
        inputs.some(
          (i) =>
            (i.hz === r.hz || i.number === r.number) &&
            (i.hz !== r.hz || i.number !== r.number)
        )
    );

  return (
    <>
      {suggestions.length > 0 ? (
        <>
          <p className="caption">
            High requires two matched calls. Medium means one. Low uses repeated
            rest reports alone and may point to a different repeater. Verify
            before using.
          </p>
          {suggestions.some((r) => r.confidence === "Conflict") && (
            <p className="caption">
              Conflicting assignments or site IDs share a color code. Narrow the
              list to a single site and scan again.
            </p>
          )}
          <div className="ais-toolbar">
            <button
              type="button"
              disabled={disabled || running || !chosen.length || conflict}
              className="button"
              onClick={() => {
                onUse(chosen);
                setSelected([]);
                setMessage("Added to draft · review below and apply to save.");
              }}
            >
              Use selected mappings
            </button>
            {conflict && (
              <span role="alert">
                Choose one color code and clear conflicting entries in the draft
                below.
              </span>
            )}
          </div>
        </>
      ) : (
        <p className="caption">
          {running
            ? "Waiting for repeat beacons or talkgroup matches…"
            : "No assignment found. Listen longer during active calls and include the site’s other downlinks in the same window."}
        </p>
      )}
    </>
  );
};

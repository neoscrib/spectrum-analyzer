import type {SearchState} from "../find-frequency/workflow";

interface ISearchStagesProps {
  state: SearchState;
}

export const SearchStages: React.FC<ISearchStagesProps> = ({state}) => {
  return (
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
          } else if (state.stage === "ready" || state.stage === "discovery") {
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
  );
};

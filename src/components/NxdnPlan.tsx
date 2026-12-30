import {useEffect, useState} from "react";
import {parseChannels, type NxdnOptions} from "../nxdn/model";
import {Summary} from "./Summary";

interface INxdnPlanProps {
  options: NxdnOptions;
  channels: number[];
  fixed: boolean;
  onApply: (options: NxdnOptions) => Promise<boolean>;
}

export const NxdnPlan: React.FC<INxdnPlanProps> = ({
  options,
  channels,
  fixed,
  onApply
}) => {
  const [list, setList] = useState("");
  const [ran, setRan] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    setList(options.channels.map((hz) => String(hz / 1e6)).join(", "));
    setRan(options.ran?.toString() ?? "");
    setError("");
  }, [options]);
  const outside = options.channels.filter((hz) => !channels.includes(hz));

  return (
    <>
      <details className="ais-details">
        <Summary>
          Channel plan &amp; RAN ·{" "}
          {options.ran === null ? "All RANs" : "RAN " + options.ran}
        </Summary>
        <p className="caption">
          The decoder frequency is always included. Add up to seven more
          frequencies in MHz, separated by commas or spaces. Channels outside
          the capture are skipped. Applying changes starts a new session.
        </p>
        <form
          className="ais-controls nxdn-plan"
          onSubmit={(e) => {
            e.preventDefault();
            try {
              const value = parseChannels(list, ran);
              setError("");
              void onApply(value);
            } catch (ex) {
              setError(
                ex instanceof Error ? ex.message : "Check the channel plan."
              );
            }
          }}
        >
          <label>
            Additional frequencies (MHz)
            <input
              value={list}
              disabled={fixed}
              onChange={(e) => setList(e.target.value)}
              placeholder="Separate frequencies with commas"
            />
          </label>
          <label>
            RAN filter
            <input
              type="number"
              min="0"
              max="63"
              step="1"
              disabled={fixed}
              value={ran}
              placeholder="All"
              onChange={(e) => setRan(e.target.value)}
            />
          </label>
          <button className="button secondary" disabled={fixed}>
            Apply channel plan
          </button>
        </form>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </details>
      {!!outside.length && (
        <p className="caption">
          Outside capture ·{" "}
          {outside.map((hz) => (hz / 1e6).toFixed(5)).join(", ")} MHz
        </p>
      )}
    </>
  );
};

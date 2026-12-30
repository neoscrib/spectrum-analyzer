import {Summary} from "./Summary";
import {downloadText} from "../download";
import {ookText, type OokOptions, type OokCapture} from "../ook/model";
import {OokBurstViewer} from "./OokBurstViewer";

interface IOokCaptureDetailsProps {
  selected: OokCapture;
  options: OokOptions;
  showBytes: boolean;
  setShowBytes: React.Dispatch<React.SetStateAction<boolean>>;
}

export const OokCaptureDetails: React.FC<IOokCaptureDetailsProps> = ({
  selected,
  options,
  showBytes,
  setShowBytes
}) => {
  const tailDescription = () => {
    if (!selected) {
      return null;
    }
    if (selected.durations.length % 2) {
      return "No following low gap was captured for the final high pulse.";
    }
    if (selected.gapLowerBound) {
      return "The last gap is an observed lower bound.";
    }
    return "All listed pulse and gap durations were captured.";
  };

  return (
    <>
      <div className="ook-burst-meta">
        <strong>
          {selected.test ? "GENERATED TEST" : "RF capture"} ·{" "}
          {(selected.frequency / 1e6).toFixed(4)} MHz ·{" "}
          {selected.bandwidth / 1000} kHz
        </strong>
        <span>
          {Math.ceil(selected.durations.length / 2)} pulses ·{" "}
          {((selected.endSeconds - selected.startSeconds) * 1000).toFixed(2)} ms
          · {selected.receivedAt}
        </span>
      </div>
      <OokBurstViewer
        key={`${selected.id}:${options.encoding}:${options.shortUs}:${options.longUs}:${options.invert}`}
        capture={selected}
        options={options}
        showBytes={showBytes}
        onShowBytes={setShowBytes}
      />
      <div className="ook-actions">
        <button
          className="button"
          onClick={() =>
            downloadText(
              `burst-${selected.id}-${selected.test ? "test" : "rf"}.ook`,
              ookText(selected),
              "text/plain"
            )
          }
        >
          Export pulse data (.ook)
        </button>
      </div>
      <details>
        <Summary>Raw pulse / gap durations (µs)</Summary>
        <div className="ook-raw-scroll">
          <table className="ook-raw">
            <thead>
              <tr>
                <th>Pulse</th>
                <th>High (µs)</th>
                <th>Low (µs)</th>
              </tr>
            </thead>
            <tbody>
              {selected.durations
                .filter((_, i) => i % 2 === 0)
                .map((high, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{high.toFixed(1)}</td>
                    <td>
                      {i * 2 + 2 === selected.durations.length &&
                      selected.gapLowerBound
                        ? "≥ "
                        : ""}
                      {selected.durations[i * 2 + 1]?.toFixed(1) ?? "—"}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="caption">
        {tailDescription()} The newest 100 bursts are kept in memory; export to
        save. Short glitches and oversized or unterminated bursts are discarded.
      </p>
    </>
  );
};

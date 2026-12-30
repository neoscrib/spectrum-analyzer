import type {OokInterpretation} from "../ook/model";
import {type Inspection, micros, overlaps} from "./ook-inspection";

const selectionAt = (
  data: OokInterpretation,
  time: number
): Inspection | null => {
  const interval = data.intervals.find(
    (run) => !run.delimiter && time >= run.startUs && time < run.endUs
  );
  if (!interval) {
    return null;
  }
  const bit = data.spans.find(
    (span) => time >= span.startUs && time < span.endUs
  );
  return {
    interval: interval.index,
    firstBit: bit?.index ?? -1,
    endBit: bit ? bit.index + 1 : -1
  };
};

interface IOokPulsePlotProps {
  data: OokInterpretation;
  hover: Inspection | null;
  onInspect: (selection: Inspection | null) => void;
  showBytes: boolean;
}

export const OokPulsePlot: React.FC<IOokPulsePlotProps> = ({
  data,
  hover,
  onInspect,
  showBytes
}) => {
  const total = data.signalEndUs;
  const xFor = (us: number) => 12 + (us / Math.max(1, total)) * 976;
  const runs = data.intervals.filter((run) => !run.delimiter);
  let points = runs
    .flatMap((run) => {
      const y = run.high ? 18 : 80;
      return [`${xFor(run.startUs)},${y}`, `${xFor(run.endUs)},${y}`];
    })
    .join(" ");
  if (runs.at(-1)?.high) {
    points += ` ${xFor(total)},80`;
  }
  const measured =
    hover?.interval !== undefined ? data.intervals[hover.interval] : undefined;
  let label =
    "Hover anywhere over the plot to measure a high pulse or low gap.";
  if (hover) {
    const first = data.spans[hover.firstBit];
    const last = data.spans[hover.endBit - 1];
    if (measured) {
      label = `${measured.high ? "High pulse" : "Low gap"} · ${micros(measured.durationUs)} µs`;
      if (first) {
        label += ` · Bit ${first.index + 1} = ${first.value}`;
      }
    } else if (first && last) {
      label =
        first === last
          ? `Bit ${first.index + 1} = ${first.value}`
          : `Bits ${first.index + 1}–${last.index + 1}`;
      label += ` · ${micros(last.endUs - first.startUs)} µs span`;
    }
  }

  return (
    <div className="ook-waveform">
      <svg
        role="img"
        tabIndex={0}
        aria-label="Sliced OOK pulse train"
        aria-describedby={hover ? "ook-timing-tooltip" : undefined}
        viewBox="0 0 1000 96"
        preserveAspectRatio="none"
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const fraction =
            (((event.clientX - rect.left) / rect.width) * 1000 - 12) / 976;
          const time = Math.max(0, Math.min(total - 1e-7, fraction * total));
          onInspect(selectionAt(data, time));
        }}
        onPointerLeave={() => onInspect(null)}
        onFocus={() => onInspect(selectionAt(data, 0))}
        onBlur={() => onInspect(null)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
            return;
          }
          event.preventDefault();
          const at = Math.max(
            0,
            Math.min(
              runs.length - 1,
              (hover?.interval ?? 0) + (event.key === "ArrowRight" ? 1 : -1)
            )
          );
          const run = runs.at(at);
          if (run) {
            onInspect(selectionAt(data, (run.startUs + run.endUs) / 2));
          }
        }}
      >
        {data.spans.map((span) => (
          <rect
            key={span.index}
            className={`ook-symbol ${span.index % 2 ? "ook-symbol-odd" : "ook-symbol-even"} ${overlaps(hover, span.index, span.index + 1) ? "is-highlighted" : ""}`}
            data-bit-index={span.index}
            data-start-us={span.startUs}
            data-end-us={span.endUs}
            data-highlighted={overlaps(hover, span.index, span.index + 1)}
            x={xFor(span.startUs)}
            y="0"
            width={Math.max(0, xFor(span.endUs) - xFor(span.startUs))}
            height="96"
          />
        ))}
        {showBytes &&
          data.spans
            .filter((span) => (span.index + 1) % 8 === 0)
            .map((span) => (
              <line
                key={span.index}
                className="ook-byte-boundary"
                data-after-bit={span.index + 1}
                data-time-us={span.endUs}
                x1={xFor(span.endUs)}
                x2={xFor(span.endUs)}
                y1="0"
                y2="96"
                vectorEffect="non-scaling-stroke"
              />
            ))}
        {measured && (
          <rect
            className="ook-measured-interval"
            data-testid="ook-measured-interval"
            data-start-us={measured.startUs}
            data-end-us={measured.endUs}
            x={xFor(measured.startUs)}
            y="1"
            width={xFor(measured.endUs) - xFor(measured.startUs)}
            height="94"
            vectorEffect="non-scaling-stroke"
          />
        )}
        <line x1="12" x2="988" y1="80" y2="80" className="ook-baseline" />
        <polyline
          points={points}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
        {/* Capture the entire height, including the empty area away from the trace. */}
        <rect
          className="ook-waveform-hit"
          x="0"
          y="0"
          width="1000"
          height="96"
        />
      </svg>
      <div className="ook-axis">
        <span>0 µs</span>
        <span>{micros(total)} µs</span>
      </div>
      <div className={`ook-timing-readout ${hover ? "is-inspecting" : ""}`}>
        <span
          id="ook-timing-tooltip"
          role={hover ? "tooltip" : undefined}
          data-testid="ook-timing-tooltip"
        >
          {label}
        </span>
      </div>
      <p className="caption">
        Sliced levels, not amplitude. All captured signal edges are shown.
        {data.intervals.at(-1)?.delimiter
          ? " Final idle delimiter omitted from the plot; its timing remains in the raw table."
          : ""}
      </p>
    </div>
  );
};

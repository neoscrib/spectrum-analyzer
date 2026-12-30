import {useCallback, useMemo, useState} from "react";
import {
  formatOokDump,
  interpretBurstWithTiming,
  type OokCapture,
  type OokOptions
} from "../ook/model";
import type {Inspection} from "./ook-inspection";
import {OokPulsePlot} from "./OokPulsePlot";
import {OokBitDump} from "./OokBitDump";

interface IOokBurstViewerProps {
  capture: OokCapture;
  options: OokOptions;
  showBytes: boolean;
  onShowBytes: (show: boolean) => void;
}

export const OokBurstViewer: React.FC<IOokBurstViewerProps> = ({
  capture,
  options,
  showBytes,
  onShowBytes
}) => {
  const data = useMemo(
    () => interpretBurstWithTiming(capture, options),
    [capture, options]
  );
  const dump = useMemo(() => formatOokDump(data.bits), [data]);
  const [hover, setHover] = useState<Inspection | null>(null);
  const inspect = useCallback(
    (next: Inspection | null) =>
      setHover((previous) =>
        previous?.firstBit === next?.firstBit &&
        previous?.endBit === next?.endBit &&
        previous?.interval === next?.interval
          ? previous
          : next
      ),
    []
  );

  return (
    <>
      <div className="ook-inspection-toolbar">
        <span>
          Hover to inspect timing · alternating shading marks interpreted bits
        </span>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={showBytes}
            disabled={!data.spans.length}
            onChange={(event) => onShowBytes(event.target.checked)}
          />
          Show byte boundaries
        </label>
      </div>
      <OokPulsePlot
        data={data}
        hover={hover}
        onInspect={inspect}
        showBytes={showBytes}
      />
      <div className="ook-bits">
        <span>
          Interpreted bits · {options.encoding.toUpperCase()}
          {dump ? ` · ${dump.truncated ? "≥ " : ""}${dump.bitCount} bits` : ""}
        </span>
        <OokBitDump dump={dump} data={data} hover={hover} onInspect={inspect} />
        {data.bits !== null && (
          <p className="caption">
            Hover a binary digit or hex group to highlight its captured waveform
            span. Use arrow keys when a bit or group has keyboard focus. Current
            interpretation uses ±25% timing tolerance; no protocol or checksum
            validation.
            {options.encoding === "nrz" && data.bits.includes("?")
              ? " NRZ byte alignment after a timing mismatch is tentative."
              : ""}
          </p>
        )}
      </div>
    </>
  );
};

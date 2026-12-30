import type {GpsPeak} from "../gps/model";

interface IGpsCorrelationProps {
  peak: GpsPeak;
  period: number;
  rate: number;
}

export const GpsCorrelation: React.FC<IGpsCorrelationProps> = ({
  peak,
  period,
  rate
}) => {
  const top = Math.max(peak.threshold * 1.2, ...peak.correlation, 1);
  const x = (value: number) => 42 + (value / period) * 610;
  const y = (value: number) => 151 - (Math.min(top, value) / top) * 125;

  return (
    <div className="gps-correlation" data-testid="gps-correlation">
      <svg
        viewBox="0 0 680 185"
        role="img"
        aria-label={`Measured PRN ${peak.prn} code-phase correlation; threshold ${peak.threshold.toFixed(2)}`}
      >
        <path d="M42 20V151H652" stroke="#40535d" fill="none" />
        <path
          d={`M42 ${y(peak.threshold)}H652`}
          stroke="#e7bb7e"
          strokeDasharray="5 4"
        />
        <polyline
          points={peak.correlation
            .map(
              (value, i) =>
                `${42 + (i / Math.max(1, peak.correlation.length - 1)) * 610},${y(value)}`
            )
            .join(" ")}
          fill="none"
          stroke={peak.accepted ? "#91e5c0" : "#a2b3c0"}
          strokeWidth="1.4"
        />
        <path
          d={`M${x(peak.codeDelayChips)} 24V151`}
          stroke="#8ea9ed"
          strokeDasharray="2 4"
        />
        <g fill="#8fa1af" fontSize="10">
          <text x="3" y="28">
            {top.toFixed(1)}×
          </text>
          <text x="20" y="154">
            0
          </text>
          <text x="40" y="170">
            0
          </text>
          <text x="317" y="170">
            Code delay ({period === 20460 ? "slots" : "chips"})
          </text>
          <text x="624" y="170">
            {period}
          </text>
        </g>
      </svg>
      <p className="caption">
        PRN {peak.prn} · {(peak.sample / rate).toFixed(3)} s ·{" "}
        {peak.dopplerHz.toFixed(1)} Hz · peak/noise {peak.metric.toFixed(2)}× ·
        threshold {peak.threshold.toFixed(2)}× · peak/secondary{" "}
        {peak.secondaryRatio.toFixed(2)}× · delay{" "}
        {peak.codeDelayChips.toFixed(3)} {period === 20460 ? "slots" : "chips"}.{" "}
        {peak.accepted
          ? "Passed search and an independent fresh dwell. Tracking validates lock."
          : "Detection rejected."}
      </p>
    </div>
  );
};

import type {GpsBatch} from "../gps/model";

interface IGpsSkyProps {
  batch: GpsBatch;
}

export const GpsSky: React.FC<IGpsSkyProps> = ({batch}) => {
  return (
    <svg
      className="skyplot"
      viewBox="0 0 200 200"
      role="img"
      aria-label="Sky plot computed from decoded broadcast ephemeris and the SDR position"
    >
      <g fill="none" stroke="#29404c">
        <circle cx="100" cy="100" r="80" />
        <circle cx="100" cy="100" r="53" strokeDasharray="2 4" />
        <circle cx="100" cy="100" r="26" strokeDasharray="2 4" />
        <path d="M20 100h160M100 20v160" />
      </g>
      <g fill="#84929f" fontSize="10" textAnchor="middle">
        <text x="100" y="12">
          N
        </text>
        <text x="100" y="196">
          S
        </text>
        <text x="190" y="104">
          E
        </text>
        <text x="9" y="104">
          W
        </text>
      </g>
      {batch.fix?.satellites.map((sat) => {
        const radius = ((90 - sat.elevationDeg) / 90) * 80;
        const az = (sat.azimuthDeg * Math.PI) / 180;
        const x = 100 + radius * Math.sin(az);
        const y = 100 - radius * Math.cos(az);
        return (
          <g key={sat.prn}>
            <circle cx={x} cy={y} r="4" fill="#91e5c0" />
            <text x={x + 6} y={y - 5} fill="#cadbd3" fontSize="9">
              G{sat.prn.toString().padStart(2, "0")}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

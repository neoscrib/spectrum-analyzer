import {Summary} from "./Summary";
import type {GoesBatch} from "../goes/model";
import {GoesConstellation} from "./GoesConstellation";

interface IGoesStatsProps {
  s?: Omit<GoesBatch, "strips" | "products"> | undefined;
}

export const GoesStats: React.FC<IGoesStatsProps> = ({s}) => {
  const readings = [
    ["Valid / rejected frames", `${s?.valid ?? 0} / ${s?.rejected ?? 0}`],
    [
      "Carrier offset",
      s?.locked ? Math.round(s.offset).toLocaleString() + " Hz" : "—"
    ],
    ["Viterbi bit errors", s?.valid ? `${s.viterbi} / 16,320` : "—"],
    ["RS bytes corrected", s?.corrected ?? 0],
    ["Packets / CRC failures", `${s?.packets ?? 0} / ${s?.crcErrors ?? 0}`],
    ["Files / image rows", `${s?.files ?? 0} / ${s?.lines ?? 0}`]
  ];

  return (
    <>
      <div className="goes-overview">
        <GoesConstellation points={s?.constellation} />
        <dl>
          {readings.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <details className="goes-details">
        <Summary>Link diagnostics</Summary>
        <p className="caption">
          927 ksym/s · BPSK · 1.205 MHz · NRZ-M · RS (255,223) × 4
        </p>
        {s && (
          <>
            <p className="caption">
              {s.seconds.toFixed(1)} s · {s.rate / 1e6} MSPS · {s.idle} idle
              frames · {s.missing} missing frames · {s.discarded} discarded
              transfers · I/Q power contrast {(100 * s.quality).toFixed(1)}%
            </p>
            <p className="caption">
              Viterbi errors compare the latest valid frame against its
              re-encoded symbols. All other counts are session totals.
            </p>
            <div className="goes-vc">
              {Object.entries(s.channels).map(([vc, count]) => (
                <span className="chip" key={vc}>
                  VC {vc} · {count}
                </span>
              ))}
            </div>
          </>
        )}
      </details>
    </>
  );
};

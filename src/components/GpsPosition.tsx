import {GpsPositionActions} from "./GpsPositionActions";
import type {GpsBatch, GpsFix} from "../gps/model";
import {GpsSky} from "./GpsSky";

interface IGpsPositionProps {
  fix: GpsFix | null | undefined;
  batch: GpsBatch | null;
  active: boolean;
  l2: boolean;
}

export const GpsPosition: React.FC<IGpsPositionProps> = ({
  fix,
  batch,
  active,
  l2
}) => {
  return (
    <>
      {!fix && (
        <p className="gps-no-fix" data-testid="gps-no-fix-reason">
          {batch?.reason ||
            "Waiting for at least four tracked satellites with validated transmit times and complete, healthy broadcast ephemeris."}
        </p>
      )}
      <div className="gps-position">
        {fix && batch && <GpsSky batch={batch} />}
        <dl className="gps-fix-readings" data-testid="gps-position">
          <div>
            <dt>Latitude</dt>
            <dd>{fix ? `${fix.latitude.toFixed(6)}°` : "—"}</dd>
          </div>
          <div>
            <dt>Longitude</dt>
            <dd>{fix ? `${fix.longitude.toFixed(6)}°` : "—"}</dd>
          </div>
          <div>
            <dt>Ellipsoidal altitude</dt>
            <dd>{fix ? `${fix.altitudeM.toFixed(1)} m` : "—"}</dd>
          </div>
          <div>
            <dt>Sample-clock bias</dt>
            <dd>{fix ? `${(fix.clockBiasS * 1e6).toFixed(3)} µs` : "—"}</dd>
          </div>
          <div>
            <dt>Satellites used</dt>
            <dd>{fix?.satellites.map((s) => `G${s.prn}`).join(", ") || "—"}</dd>
          </div>
          <div>
            <dt>GDOP / PDOP / HDOP</dt>
            <dd>
              {fix
                ? [fix.gdop, fix.pdop, fix.hdop]
                    .map((n) => n.toFixed(2))
                    .join(" / ")
                : "—"}
            </dd>
          </div>
          <div>
            <dt>Range residual RMS</dt>
            <dd>{fix ? `${fix.residualRmsM.toFixed(1)} m` : "—"}</dd>
          </div>
          <div>
            <dt>Modelled horizontal σ</dt>
            <dd>{fix ? `${fix.horizontalSigmaM.toFixed(1)} m` : "—"}</dd>
          </div>
          <div>
            <dt>UTC from broadcast parameters</dt>
            <dd>
              {fix?.utcUnixSeconds != null
                ? new Date(fix.utcUnixSeconds * 1000).toISOString()
                : "Unavailable"}
            </dd>
          </div>
        </dl>
      </div>
      <GpsPositionActions batch={batch} active={active} />
      <p className="caption">
        {l2
          ? "CM repeats every 20 ms and CL every 1.5 s. Phase counts 1.023 MHz slots. Ranging uses CNAV transmit time and the tracked CM epoch."
          : "Code phase repeats every millisecond. Ranging requires navigation timing."}{" "}
        The clock bias is relative to an RF-derived sample-clock epoch. Position
        uses decoded broadcast ephemeris, satellite clock corrections and Earth
        rotation; ionosphere correction{" "}
        {fix?.ionosphereCorrected ? "applied" : "awaits broadcast parameters"}.
        Standard-atmosphere troposphere estimation{" "}
        {fix ? "applied" : "awaits a solution"}.{" "}
        {l2
          ? "Live reception checks saved L2C orbits against the device clock. A fix requires fresh CNAV timing."
          : "The date resolves the GPS week era. Live reception also checks cached orbits against the device clock."}
      </p>
    </>
  );
};

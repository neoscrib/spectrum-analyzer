import {
  gpsDefaults,
  l2Defaults,
  type GpsBatch,
  type GpsOptions
} from "../gps/model";
import type {Settings} from "../model";
import type {ReplayState} from "../radio";
import {generatedReceiver} from "../sources/provenance";

interface IGpsBandSelectorProps {
  batch: GpsBatch | null;
  l2: boolean;
  settings: Settings;
  readOnly: boolean;
  active: boolean;
  replay: ReplayState | null;
  onApply: (options: GpsOptions) => Promise<unknown>;
  setError: React.Dispatch<React.SetStateAction<string>>;
}

export const GpsBandSelector: React.FC<IGpsBandSelectorProps> = ({
  batch,
  l2,
  settings,
  readOnly,
  active,
  replay,
  onApply,
  setError
}) => {
  const renderSignalInfo = () => {
    if (generator) {
      return `${generator}; not received satellite RF.`;
    }
    if (l2) {
      return "PRN 1 at +1,250 Hz, CM and CL with noise, CNAV default pages and a two-second outage every 40 seconds. No position data.";
    }
    return (
      <>
        PRN 1 at +1,250 Hz, with noise and a 2-second outage every 10 seconds.
        This acquisition/tracking fixture contains no valid navigation message
        or position.
      </>
    );
  };
  const generated = batch?.source === "test";
  const generator = generatedReceiver(batch?.input?.metadata);

  return (
    <>
      <div className="gps-controls">
        <label>
          GPS signal
          <select
            aria-label="GPS signal"
            value={settings.gps.signal}
            disabled={readOnly || (active && !!replay)}
            onChange={(e) =>
              void (async () => {
                const choice = e.target.value;
                let options;
                if (settings.gpsAlternate?.signal === choice) {
                  options = settings.gpsAlternate;
                } else if (choice === "l2c") {
                  options = l2Defaults;
                } else {
                  options = gpsDefaults;
                }
                try {
                  await onApply(options);
                } catch (e) {
                  setError(String(e));
                }
              })()
            }
          >
            <option value="l1">GPS L1 C/A · 1575.420 MHz</option>
            <option value="l2c">GPS L2C · 1227.600 MHz</option>
          </select>
        </label>
        <p className="caption">
          {l2
            ? "CM acquisition · CL pilot · CNAV. Search takes longer on L2C."
            : "C/A acquisition · LNAV."}{" "}
          Changing bands retunes the receiver and clears the current fix.
        </p>
      </div>
      <p className="caption">
        GPS signals normally sit below the noise floor. Use a suitable{" "}
        {l2 ? "L2" : "L1"} antenna with a clear sky view. Power an active
        antenna externally. Spectrum leaves antenna power off.
      </p>
      {generated && (
        <p className="p25-test-note">
          GENERATED RF TEST · {renderSignalInfo()}
        </p>
      )}
    </>
  );
};

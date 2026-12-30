import {ChevronDown} from "lucide-react";
import {decoders} from "../model";
import {controlMHz} from "../p25/profiles";
import {mhz} from "./frequency-format";
import {useAnalyzer} from "./useAnalyzer";

export const ChannelFields: React.FC = () => {
  const {
    signals: {appliedMonitor},
    display: {monitoredPreset, displaySettings},
    hardware: {settings, channelInput, setChannelInput, source},
    tuning: {apply}
  } = useAnalyzer();
  const multichannel =
    settings.decoder === "nxdn" || settings.decoder === "dmr";
  const fileTuning = multichannel && source === "replay";
  const locked = !!appliedMonitor || fileTuning;
  const displayedFrequency = () => {
    if (fileTuning) {
      return controlMHz(displaySettings.channel);
    }
    return appliedMonitor ? mhz(displaySettings.channel) : channelInput;
  };
  const frequencyLabel = () => {
    if (appliedMonitor) {
      if (monitoredPreset) {
        return "Selected audio frequency";
      }
      return "Bank reference frequency";
    }
    if (settings.decoder === "p25") {
      return "Control frequency";
    }
    return "Decoder frequency";
  };

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void apply({
            ...settings,
            channel: Number(channelInput) * 1e6
          });
        }}
      >
        <label className="field-label" htmlFor="channel">
          {frequencyLabel()}
        </label>
        <div className="channel-input">
          <input
            id="channel"
            type="number"
            step={
              settings.decoder === "p25" || multichannel ? "0.000001" : "0.0001"
            }
            value={displayedFrequency()}
            readOnly={locked}
            onChange={(e) => setChannelInput(e.target.value)}
          />
          <span>MHz</span>
          <button type="submit" aria-label="Tune decoder" disabled={locked}>
            Set
          </button>
        </div>
      </form>
      <div className="two-fields">
        <div>
          <label className="field-label" htmlFor="bandwidth">
            Channel width
          </label>
          <div className="select-wrap full">
            <select
              id="bandwidth"
              disabled={locked}
              value={displaySettings.bandwidth}
              onChange={(e) =>
                void apply({
                  ...settings,
                  bandwidth: Number(e.target.value)
                })
              }
            >
              {(decoders.find((d) => d.id === settings.decoder)?.bandwidths
                .length
                ? decoders.find((d) => d.id === settings.decoder)!.bandwidths
                : [settings.bandwidth]
              ).map((v) => (
                <option key={v} value={v}>
                  {v / 1000} kHz
                </option>
              ))}
            </select>
            <ChevronDown size={13} />
          </div>
        </div>
        {settings.decoder === "wfm" && (
          <div>
            <label className="field-label" htmlFor="deemphasis">
              De-emphasis
            </label>
            <div className="select-wrap full">
              <select
                id="deemphasis"
                value={settings.deemphasis}
                onChange={(e) =>
                  void apply({
                    ...settings,
                    deemphasis: Number(e.target.value)
                  })
                }
              >
                <option value="75">75 µs · US</option>
                <option value="50">50 µs · EU</option>
                <option value="0">Off</option>
              </select>
              <ChevronDown size={13} />
            </div>
          </div>
        )}
      </div>
    </>
  );
};

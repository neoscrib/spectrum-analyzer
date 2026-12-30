import {useEffect, useState} from "react";
import {parseAdditional} from "../dmr/monitor";
import {channelMHz} from "./dmr-format";
import type {IDmrPanelProps} from "./DmrPanel";
import {Summary} from "./Summary";

interface IDmrMonitorProps extends Pick<
  IDmrPanelProps,
  "settings" | "onApply"
> {
  monitored: number[] | undefined;
  disabled: boolean;
}

export const DmrMonitor: React.FC<IDmrMonitorProps> = ({
  settings: {channel, dmr},
  monitored,
  disabled,
  onApply
}) => {
  const saved = (dmr.channels ?? []).map(channelMHz).join(", ");
  const [text, setText] = useState(saved);
  const [error, setError] = useState("");
  useEffect(() => {
    setText(saved);
    setError("");
  }, [saved]);
  const paused = !!dmr.capacity?.enabled;
  const outside = dmr.channels?.filter((hz) => !monitored?.includes(hz)) ?? [];
  const status = () => {
    if (paused) {
      return "Paused for Capacity Plus";
    }
    if (!monitored) {
      return "Off";
    }
    return (
      monitored.length +
      " of " +
      (monitored.length + outside.length) +
      " in capture"
    );
  };
  const apply = async () => {
    try {
      const channels = parseAdditional(text, channel);
      setError("");
      if (await onApply({...dmr, channels})) {
        setText(channels.map(channelMHz).join(", "));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check the frequencies.");
    }
  };

  return (
    <details className="ais-details dmr-monitor">
      <Summary>Additional frequencies · {status()}</Summary>
      <p className="caption">
        Monitor both slots on {channelMHz(channel)} MHz and up to seven other
        frequencies in this capture. No repeater numbers or retuning needed.
        Applying starts a new session. Leave blank to monitor only the tuned
        channel.
      </p>
      {paused && (
        <p className="caption">
          Turn off Follow Capacity Plus and apply its channel plan to resume
          this list. Your repeater map stays saved.
        </p>
      )}
      <form
        className="ais-controls"
        onSubmit={(event) => {
          event.preventDefault();
          void apply();
        }}
      >
        <label>
          Additional frequencies (MHz)
          <textarea
            rows={2}
            value={text}
            disabled={disabled || paused}
            onChange={(event) => setText(event.target.value)}
            placeholder="Separate frequencies with commas, spaces or new lines"
          />
        </label>
        <button className="button secondary" disabled={disabled || paused}>
          Apply frequencies
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {monitored && outside.length > 0 && (
        <p className="caption">
          Outside capture · {outside.map(channelMHz).join(", ")} MHz
        </p>
      )}
    </details>
  );
};

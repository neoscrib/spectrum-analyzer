import type {ReplayOptions} from "../meteor/types";

interface IMeteorReplayOptionsProps {
  options: ReplayOptions;
  setOptions: React.Dispatch<React.SetStateAction<ReplayOptions>>;
}

export const MeteorReplayOptions: React.FC<IMeteorReplayOptionsProps> = ({
  options,
  setOptions
}) => {
  return (
    <>
      <label>
        Start (seconds)
        <input
          aria-label="Meteor replay start"
          type="number"
          value={options.startSeconds}
          onChange={(e) =>
            setOptions((o) => ({
              ...o,
              startSeconds: Number(e.target.value)
            }))
          }
        />
      </label>
      <label>
        Duration (seconds; blank = rest)
        <input
          aria-label="Meteor replay duration"
          type="number"
          value={options.durationSeconds ?? ""}
          onChange={(e) =>
            setOptions((o) => ({
              ...o,
              durationSeconds:
                e.target.value === "" ? null : Number(e.target.value)
            }))
          }
        />
      </label>
      <label>
        Replay frequency adjustment (Hz)
        <input
          aria-label="Meteor replay adjustment"
          type="number"
          value={options.frequencyOffsetHz}
          onChange={(e) =>
            setOptions((o) => ({
              ...o,
              frequencyOffsetHz: Number(e.target.value)
            }))
          }
        />
      </label>
      <label>
        Replay reacquisition timeout (s)
        <input
          aria-label="Meteor replay reacquisition"
          type="number"
          value={options.reacquireSeconds ?? 0}
          onChange={(e) =>
            setOptions((o) => ({
              ...o,
              reacquireSeconds: Number(e.target.value)
            }))
          }
        />
      </label>
      <label>
        Replay residual search (Hz; blank = default)
        <input
          aria-label="Meteor replay carrier range"
          type="number"
          value={options.carrierLimitHz ?? ""}
          onChange={(e) =>
            setOptions((o) => ({
              ...o,
              carrierLimitHz:
                e.target.value === "" ? undefined : Number(e.target.value)
            }))
          }
        />
      </label>
      <label>
        Original capture start (UTC)
        <input
          aria-label="Meteor capture UTC"
          value={options.recordingStartUtc ?? ""}
          onChange={(e) =>
            setOptions((o) => ({...o, recordingStartUtc: e.target.value}))
          }
        />
      </label>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={options.historicalDoppler ?? false}
          onChange={(e) =>
            setOptions((o) => ({
              ...o,
              historicalDoppler: e.target.checked
            }))
          }
        />
        Recorded orbital Doppler · original TLE + UTC
      </label>
    </>
  );
};

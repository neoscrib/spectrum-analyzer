import type {NxdnBatch} from "../nxdn/model";
import {own} from "../own";
import {type DmrBatch, type DmrCall, suppressionLabels} from "../dmr/model";
import {DEFAULT_P25_MIX, type P25Mix} from "../p25/audio";
import {CallAudioControls} from "./CallAudioControls";
import {DmrTarget} from "./DmrTarget";
import {DmrCaller} from "./DmrCaller";
import {callLabels} from "../p25/now-playing";

const labelsByState = {...callLabels, ...suppressionLabels};

interface IDmrNowPlayingProps {
  active: boolean;
  calls: DmrCall[];

  batch: DmrBatch | NxdnBatch | null;
  monitored?: number[] | undefined;
  channels?: number[] | undefined;
  playing: boolean;
  mix: P25Mix;
  setMix: React.Dispatch<React.SetStateAction<P25Mix>>;
  nameOf: (n: number) => string;
  state: (call: DmrCall) => keyof typeof labelsByState;
  names: Record<number, string>;
}

export const DmrNowPlaying: React.FC<IDmrNowPlayingProps> = ({
  active,
  calls,
  batch,
  monitored,
  channels,
  playing,
  mix,
  setMix,
  nameOf,
  state,
  names
}) => {
  const capacity = batch?.capacity;
  const following = !!capacity?.following;
  const current = active ? calls.filter((c) => !c.End) : [];
  const receivers =
    monitored?.map((_, i) => i + 1) ??
    (following && capacity.monitored.map((r) => r.number));
  let lanes;
  if (channels) {
    lanes = channels.map((_, i) => i + 1);
  } else if (receivers) {
    const slots = receivers.flatMap((n) => [n * 2 - 1, n * 2]);
    lanes = Array.from(new Set([...slots, ...current.map((c) => c.Lane)]));
  } else if (current.some((c) => !c.slot)) {
    lanes = current.map((c) => c.Lane).sort((a, b) => a - b);
  } else {
    lanes = [1, 2];
  }
  const audioStatus = () => {
    if (batch?.fast) {
      return "Fast replay skips audio. Turn off “Process as fast as possible” to listen.";
    }
    if (channels) {
      return playing
        ? "Listening to clear voice on monitored channels."
        : "Select Play audio to hear clear NXDN calls.";
    }
    if (monitored) {
      return playing
        ? "Listening to both slots on all monitored frequencies."
        : "Select Play audio to hear clear calls on all monitored frequencies.";
    }
    if (following) {
      if (playing) {
        return "Listening on all mapped slots in capture.";
      }
      return "Select Play audio to hear clear calls on mapped slots.";
    }
    if (playing) {
      return "Listening for clear voice on the tuned channel.";
    }
    return "Select Play audio to hear clear voice on both slots.";
  };

  return (
    <section className="p25-now-playing" aria-label="Now Playing">
      <div className="p25-playback-heading">
        <h3>Now Playing</h3>
        {mix.solo !== null && (
          <button onClick={() => setMix({...mix, solo: null})}>
            Clear solo · {nameOf(mix.solo)}
          </button>
        )}
        <button onClick={() => setMix(DEFAULT_P25_MIX)}>Reset mix</button>
      </div>
      <div className="p25-table-scroll">
        <table
          aria-label={channels ? "Active NXDN channels" : "Active DMR channels"}
        >
          <thead>
            <tr>
              {[
                "Channel",
                "Destination",
                "Alias",
                "Radio",
                "Status",
                "Audio"
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lanes.map((lane) => {
              const c = current.find((x) => x.Lane === lane);
              const status = c && state(c);
              const name = nameOf(lane);
              const rest =
                active &&
                following &&
                capacity.locked &&
                capacity.rest === lane &&
                !c;
              const ad =
                active && following
                  ? capacity.activity.find((a) => a.LSN === lane)
                  : undefined;
              const frequency =
                c?.frequency ??
                capacity?.monitored.find(
                  (r) => r.number === Math.ceil(lane / 2)
                )?.hz;
              const renderTarget = () => {
                if (c) {
                  return <DmrTarget call={c} />;
                }
                if (ad) {
                  return (ad.Group ? "TG " : "Radio ") + ad.Target;
                }
                return "—";
              };
              const callLabel = () => {
                if (c) {
                  if (c.Group) {
                    return names[c.Target] || "Unlisted talkgroup";
                  }
                  return "Individual";
                }
                return "—";
              };
              const slotStatus = () => {
                if (rest) {
                  return "Rest";
                }
                if (status) {
                  return own(labelsByState, status);
                }
                if (ad) {
                  return "Announced";
                }
                if (active) {
                  return "Idle";
                }
                return "Stopped";
              };
              return (
                <tr key={lane}>
                  <td>
                    {name}
                    {following && frequency && (
                      <small className="p25-call-mode">
                        {(frequency / 1e6).toFixed(5)} MHz
                      </small>
                    )}
                    {c?.color !== undefined && (
                      <small className="p25-call-mode">
                        {channels ? "RAN" : "CC"} {c.color}
                      </small>
                    )}
                  </td>
                  <td>{renderTarget()}</td>
                  <td className="p25-now-alias">{callLabel()}</td>
                  <td>{c ? <DmrCaller call={c} /> : "—"}</td>
                  <td>
                    <span
                      className="p25-call-state"
                      title={c?.Reason}
                      data-state={rest ? "control" : status}
                    >
                      {slotStatus()}
                    </span>
                    {c?.Emergency && (
                      <small className="p25-call-mode">Emergency</small>
                    )}
                  </td>
                  <td>
                    <CallAudioControls
                      id={lane}
                      label={name.toLowerCase()}
                      mix={mix}
                      onMix={setMix}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="caption">
        {audioStatus()}{" "}
        {!channels &&
          current.some((c) => !c.slot) &&
          "Phase indicates alternating bursts while slot numbers are unknown."}
      </p>
    </section>
  );
};

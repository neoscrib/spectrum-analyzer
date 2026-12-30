import init, {WfmDecoder} from "../wasm/wfm";
import {initCore, createChannelizer} from "./channelizer";
import type {Settings} from "../model";
import type {DecoderPlugin} from "./plugins";
import type {DecoderEvent} from "../types";
import type {RdsStatus} from "../rds/model";
import {MultiplexStream} from "./multiplex-stream";
import {SameAudio} from "./same-audio";

export const wfmPlugin = async (s: Settings): Promise<DecoderPlugin> => {
  await Promise.all([init(), initCore()]);
  const front = createChannelizer(s);
  const native = new WfmDecoder(
    s.channel - s.center,
    s.bandwidth,
    s.deemphasis
  );
  native.set_stereo_enabled(s.stereo);
  native.set_rds_enabled(s.rds);
  const same = new SameAudio(48000, "wfm", s.channel);
  let nativeSameEnabled = false;
  let disposed = false;
  const setSameOptions = async (options: Settings["same"]) => {
    nativeSameEnabled = options.enabled;
    await same.configure(options);
    if (!disposed) {
      native.set_audio_tap_enabled(same.active);
    }
  };
  await setSameOptions(s.same);
  let samplesSinceRds = 0;
  let rdsDue = true;
  let multiplex: MultiplexStream | undefined;
  return {
    setSameOptions,
    finish: () => same.finish(),
    setMultiplexEnabled(enabled, options) {
      if (enabled && multiplex) {
        if (options) {
          multiplex = multiplex.reconfigure(options);
        }
        return;
      }
      if (!enabled && !multiplex) {
        return;
      }
      multiplex?.dispose();
      multiplex = enabled
        ? new MultiplexStream(
            native.multiplex_sample_rate(),
            s.acceleration,
            options
          )
        : undefined;
      native.set_multiplex_enabled(enabled);
    },
    setStereoEnabled(enabled) {
      native.set_stereo_enabled(enabled);
    },
    setRdsEnabled(enabled) {
      native.set_rds_enabled(enabled);
      rdsDue = true;
    },
    process(iq, firstSample) {
      const baseband = front.process(iq);
      const samples = native.process_baseband(baseband);
      samplesSinceRds += baseband.length / 2;
      let rds: RdsStatus | undefined;
      if (rdsDue || samplesSinceRds >= native.multiplex_sample_rate() / 5) {
        rds = JSON.parse(native.rds_status()) as RdsStatus;
        samplesSinceRds = 0;
        rdsDue = false;
      }
      const events: DecoderEvent[] = [
        {
          type: "audio",
          samples,
          sampleRate: 48000,
          channels: 2,
          firstSample
        },
        {
          type: "telemetry",
          protocol: "wfm",
          stereo: native.stereo_locked(),
          pilotLevel: native.pilot_level(),
          rds
        }
      ];
      if (nativeSameEnabled) {
        events.push(
          ...same.process(native.take_audio_tap(), firstSample / 2400000)
        );
      }
      const frame = multiplex?.process(native.take_multiplex());
      if (frame) {
        events.push({type: "spectrum", protocol: "wfm", multiplex: frame});
      }
      return events;
    },
    dispose() {
      disposed = true;
      multiplex?.dispose();
      same.dispose();
      native.free();
      front.free();
    }
  };
};

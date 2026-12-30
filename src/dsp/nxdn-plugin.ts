import type {DecoderInput} from "../meteor/model";
import type {Settings} from "../model";
import type {DecoderEvent} from "../types";
import {NxdnLane} from "../nxdn/lane";
import {ChannelBank} from "../gpu/bank";
import {isRecord, finite} from "../json";
import {channelsInBand, type NxdnBatch} from "../nxdn/model";
import init from "../wasm/nxdn";
import initVoice from "../wasm/dmr_voice";
import {initCore} from "./channelizer";
import type {DecoderPlugin} from "./plugins";

export const nxdnPlugin = async (
  s: Settings,
  input?: DecoderInput
): Promise<DecoderPlugin> => {
  if (
    (input?.sampleRate ?? s.sampleRate) !== 2400000 ||
    (input?.format ?? "cu8") !== "cu8"
  ) {
    throw Error("NXDN48 requires 2.4 MSPS CU8.");
  }
  const info = input?.metadata?.receiver;
  let usable = 2400000;
  if (!input?.replay && isRecord(info)) {
    if (finite(info.nativeRate)) {
      usable = Math.min(usable, info.nativeRate);
    }
    if (finite(info.usableBandwidthHz)) {
      usable = Math.min(usable, info.usableBandwidthHz);
    }
  }
  const channels = channelsInBand(s, usable);
  if (!channels.length || channels.length > 8) {
    throw Error("Keep an NXDN channel inside the usable capture.");
  }
  const fast = !!input?.replay?.fast;
  await Promise.all([initCore(), init(), fast ? undefined : initVoice()]);
  const batch: NxdnBatch = {
    channels,
    fast,
    referenceTime: input?.referenceTime,
    source: input?.replay ? "replay" : "live",
    seconds: 0,
    calls: [],
    frames: 0,
    facch: 0,
    failed: 0,
    rejected: 0,
    filtered: 0,
    voice: 0,
    codes: []
  };
  const lanes: NxdnLane[] = [];
  let bank: ChannelBank | undefined;
  const dispose = () => {
    bank?.dispose();
    bank = undefined;
    for (const lane of lanes.splice(0)) {
      lane.dispose();
    }
  };
  try {
    for (const [i, hz] of channels.entries()) {
      lanes.push(new NxdnLane(hz, i + 1, s.center));
    }
    const first = lanes.at(0);
    if (
      first &&
      s.acceleration !== "cpu" &&
      (lanes.length > 1 || s.acceleration === "gpu")
    ) {
      bank = new ChannelBank(
        s.acceleration,
        "NXDN FIR",
        lanes.map((l) => l.front),
        channels.map((hz) => hz - s.center),
        first.front.coefficients(),
        50
      );
    }
  } catch (error) {
    dispose();
    throw error;
  }
  let speechEnabled = false;
  let last = -Infinity;
  let origin: number | undefined;
  let endSample = 0;
  const process = (
    iq: Uint8Array,
    first: number,
    filtered?: Float32Array[],
    finish = false
  ): DecoderEvent[] => {
    origin ??= first;
    endSample = first + (finish ? 0 : iq.length / 2);
    batch.seconds = endSample / 2400000;
    if (!input?.replay) {
      batch.referenceTime ??= new Date(
        Date.now() - batch.seconds * 1000
      ).toISOString();
    }
    const events: DecoderEvent[] = [];
    for (const [index, lane] of lanes.entries()) {
      for (const f of lane.frames(
        filtered?.at(index) ?? lane.front.process(iq)
      )) {
        // Correct the common channelizer's FIR delay and decimation phase.
        const at = Math.max(0, (origin - 551) / 2400000 + f.at / 48000);
        if (at + 0.079 > batch.seconds) {
          continue;
        }
        batch.frames++;
        batch.facch += f.facch;
        batch.failed += f.errors;
        if (!batch.codes.includes(f.ran)) {
          batch.codes.push(f.ran);
        }
        if (s.nxdn?.ran != null && f.ran !== s.nxdn.ran) {
          batch.filtered++;
          lane.finishCall();
          continue;
        }
        lane.receive(f, at, batch, first, events, speechEnabled);
      }
      if (finish) {
        lane.finishCall();
      } else {
        lane.expire(batch.seconds);
      }
    }
    if (finish || batch.seconds - last >= 0.2) {
      last = batch.seconds;
      batch.rejected = lanes.reduce((n, l) => n + l.rx.rejected, 0);
      batch.calls = batch.calls.sort((a, b) => b.start - a.start).slice(0, 60);
      events.push({
        type: "telemetry",
        protocol: "nxdn",
        batch: {
          ...batch,
          calls: batch.calls.map((c) => ({...c})),
          codes: [...batch.codes]
        }
      });
    }
    return events;
  };
  return {
    process,
    setSpeechEnabled(enabled) {
      speechEnabled = enabled;
    },
    async processAsync(iq, first) {
      return process(iq, first, await bank?.run(iq));
    },
    finish() {
      bank?.resume();
      // Drain RF, matched-filter and synchronization lookahead without moving the clock.
      return process(
        new Uint8Array(20000).fill(128),
        endSample,
        undefined,
        true
      );
    },
    dispose
  };
};

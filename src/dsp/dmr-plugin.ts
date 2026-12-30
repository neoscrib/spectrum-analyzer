import {ChannelBank} from "../gpu/bank";
import {SiteSurvey} from "../dmr/discovery";
import {additionalChannels, monitorFrequencies} from "../dmr/monitor";
import {
  CapacityTracker,
  channelSet,
  mapped,
  type Repeater
} from "../dmr/capacity";
import type {ReceiverInfo} from "../sources/model";
import initVoice from "../wasm/dmr_voice";
import {VoiceTracker} from "./dmr-voice";
import "../dmr/wasm_exec.js";
import url from "../dmr/dmr.wasm?url";
import {Channelizer} from "../wasm/dsp_core";
import {initCore} from "./channelizer";
import {History, type DmrEvent} from "../dmr/model";
import type {Settings} from "../model";
import type {DecoderInput} from "../meteor/model";
import type {DecoderEvent} from "../types";
import type {DecoderPlugin} from "./plugins";

type Call = (
  method: string,
  value?: string | Uint8Array,
  seconds?: number,
  index?: number
) => string;
let engine: Promise<Call> | undefined;
const load = async () => {
  const scope = globalThis as typeof globalThis & {
    Go: new () => {
      importObject: WebAssembly.Imports;
      run(instance: WebAssembly.Instance): Promise<void>;
    };
    spectrumDMR: Call;
  };
  const go = new scope.Go();
  const result = await WebAssembly.instantiateStreaming(
    fetch(url),
    go.importObject
  );
  void go.run(result.instance);
  if (!scope.spectrumDMR) {
    throw Error("DMR WASM did not initialize");
  }
  return scope.spectrumDMR;
};
export const dmrPlugin = async (
  s: Settings,
  input?: DecoderInput
): Promise<DecoderPlugin> => {
  if (
    (input?.sampleRate ?? s.sampleRate) !== 2400000 ||
    (input?.format ?? "cu8") !== "cu8"
  ) {
    throw Error("DMR requires 2.4 MSPS CU8");
  }
  const [call] = await Promise.all([
    (engine ??= load()),
    initCore(),
    initVoice()
  ]);
  const o = s.dmr;
  const options = JSON.stringify({
    classify: o.classify,
    network: o.network,
    groupNetwork: o.groupNetwork
  });
  const info = input?.metadata?.receiver as ReceiverInfo | undefined;
  const width = input?.replay
    ? 2400000
    : Math.min(
        2400000,
        info?.nativeRate ?? 2400000,
        info?.usableBandwidthHz ?? 2400000
      );
  const survey = s.dmrScan ? new SiteSurvey() : undefined;
  const following = !survey && mapped(o.capacity, s.channel);
  const independent = !survey && additionalChannels(o).length > 0;
  const site = new CapacityTracker(following, o.capacity?.color ?? null);
  const taps = 1201;
  const decimation = 50;
  const groupDelay = (taps - 1) / 2;
  const history = new History(o, s.channel);
  const fast = !!input?.replay?.fast;
  const voice = new VoiceTracker(fast, o.retention, o.limit);
  let output: DecoderEvent[] = [];
  let firstSample = 0;
  let now = 0;
  let origin: number | undefined;
  let reference = input?.referenceTime;
  let last = -Infinity;
  let wall = -Infinity;
  let processingMs = 0;
  let monitored: Repeater[] = [];
  let channels: {front: Channelizer; repeater: Repeater}[] = [];
  let generation = 0;
  let settleUntil = survey ? 0.15 : 0;
  let bank: ChannelBank | undefined;
  const release = () => {
    bank?.dispose();
    bank = undefined;
    voice.dispose();
    for (const c of channels) {
      c.front.free();
    }
    channels = [];
    call("close", "", 0, 0);
  };
  const open = () => {
    // Unmapped frequencies only need local receiver IDs for WASM and mixing.
    const frequencies = independent ? monitorFrequencies(s, width) : s.dmrScan;
    monitored =
      frequencies?.map((hz, i) => ({hz, number: i + 1})) ??
      channelSet(o.capacity, s.channel, s.center, width);
    if (
      survey &&
      (monitored.length > 8 ||
        monitored.some((r) => Math.abs(r.hz - s.center) + 6250 > width / 2))
    ) {
      throw Error("DMR discovery window exceeds usable capture.");
    }
    if (!monitored.length) {
      throw Error("No DMR repeater in the usable capture.");
    }
    for (const repeater of monitored) {
      const error = call("start", options, 0, repeater.number);
      if (error) {
        release();
        throw Error(error);
      }
      channels.push({
        repeater,
        front: new Channelizer(repeater.hz - s.center, 6250, taps, decimation)
      });
    }
    if (
      s.acceleration !== "cpu" &&
      (channels.length > 1 || s.acceleration === "gpu")
    ) {
      bank = new ChannelBank(
        s.acceleration,
        "DMR FIR",
        channels.map((c) => c.front),
        channels.map((c) => c.repeater.hz - s.center),
        channels[0]!.front.coefficients(),
        decimation
      );
    }
  };
  open();
  type NativeEvent = DmrEvent & {Audio?: string};
  const decode = (iq?: Uint8Array, filtered?: Float32Array[]) => {
    const pending: {event: NativeEvent; r: Repeater}[] = [];
    for (const [index, {front, repeater: r}] of channels.entries()) {
      const data = iq && (filtered?.at(index) ?? front.process(iq));
      const bytes = data
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : "";
      const raw = call(
        iq ? "feed" : "flush",
        bytes,
        now - (origin ?? 0),
        r.number
      );
      if (!raw) {
        continue;
      }
      if (!raw.startsWith("[")) {
        throw Error(raw);
      }
      for (const event of JSON.parse(raw) as NativeEvent[]) {
        pending.push({event, r});
      }
    }
    // One serial space and one sample clock across all receivers.
    pending.sort((a, b) => a.event.At - b.event.At);
    for (const {
      event: {Audio, ...e},
      r
    } of pending) {
      const delay = (groupDelay - (decimation - 1)) / 2400000;
      e.At = Math.max(
        0,
        e.At + (origin ?? 0) - (e.Burst === "Assembly" ? 0 : delay)
      );
      if (survey) {
        survey.receive(e, r.hz);
        continue;
      }
      if (following || independent) {
        e.Frequency = r.hz;
      }
      if (!site.accepts(e.Color)) {
        continue;
      }
      // Independent carriers can belong to different sites, even with the
      // same color code. Only the primary contributes to site detection.
      if (e.Control && (!independent || r.hz === Math.round(s.channel))) {
        site.receive(e, r.hz);
      }
      const {Voice} = e;
      if (Voice) {
        if (r.number) {
          Voice.ID = Voice.ID * 16 + r.number + generation * 2 ** 36;
          // Unknown CACH phase stays separate from confirmed logical slots.
          Voice.Lane = (r.number - 1) * 2 + (e.Slot || 16 + Voice.Lane - 2);
        }
        if (Audio && !Voice.Suppression && e.State === "burst") {
          e.State = "clear";
        }
        const audio = voice.receive(e, Voice, Audio, now, firstSample, r.hz);
        if (audio) {
          output.push(audio);
        }
      }
      history.add(e, reference);
    }
  };
  const publish = (end: boolean): DecoderEvent[] => {
    const events = output;
    output = [];
    if (
      !end &&
      (now - last < 0.33 ||
        (input?.replay?.fast && performance.now() - wall < 180))
    ) {
      return events;
    }
    last = now;
    wall = performance.now();
    history.trim(now);
    return [
      ...events,
      {
        type: "telemetry",
        protocol: "dmr",
        batch: {
          seconds: now,
          discovery: survey && {
            seconds: now - (origin ?? now),
            carriers: survey.snapshot()
          },
          calls: voice.snapshot(now, end),
          fast,
          frequency: s.channel,
          capacity: site.snapshot(now, s.center, independent ? [] : monitored),
          ...(independent ? {monitoredHz: monitored.map((r) => r.hz)} : {}),
          referenceTime: reference,
          source: input?.replay ? "replay" : "live",
          processingMs,
          bursts: history.bursts,
          packets: history.packets,
          rejected: history.rejected,
          privacy: history.privacy,
          protected: history.protected,
          unsupported: history.unsupported,
          observations: [...history.observations],
          events: [...history.events]
        }
      }
    ];
  };
  const process = (
    iq: Uint8Array,
    first: number,
    filtered?: Float32Array[],
    start = performance.now()
  ) => {
    firstSample = first;
    now = (first + iq.length / 2) / 2400000;
    if (first / 2400000 < settleUntil) {
      return [];
    }
    origin ??= first / 2400000;
    if (!reference && !input?.replay) {
      reference = new Date(Date.now() - now * 1000).toISOString();
    }
    decode(iq, filtered);
    processingMs += performance.now() - start;
    return publish(false);
  };
  return {
    recenter(next) {
      release();
      site.retuned(now);
      s = next;
      generation++;
      origin = undefined;
      settleUntil = now + 0.08;
      last = -Infinity;
      open();
    },
    process,
    async processAsync(iq, first) {
      const start = performance.now();
      const baseband =
        bank && first / 2400000 >= settleUntil ? await bank.run(iq) : undefined;
      return process(iq, first, baseband, start);
    },
    finish() {
      // At EOF the final 600 input samples are still in the linear-phase
      // FIR. Drain just that delay with neutral IQ, without advancing RF time.
      if (origin !== undefined) {
        bank?.resume();
        decode(new Uint8Array(groupDelay * 2).fill(128));
      }
      decode();
      return publish(true);
    },
    dispose: release
  };
};

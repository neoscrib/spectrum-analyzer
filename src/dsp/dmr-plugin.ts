import initVoice from "../wasm/dmr_voice";
import { VoiceTracker } from "./dmr-voice";
import "../dmr/wasm_exec.js";
import url from "../dmr/dmr.wasm?url";
import { Channelizer } from "../wasm/dsp_core";
import { initCore } from "./channelizer";
import { History, type DmrEvent, type VoiceInfo } from "../dmr/model";
import type { Settings } from "../model";
import type { DecoderInput } from "../meteor/model";
import type { DecoderEvent } from "../types";
import type { DecoderPlugin } from "./plugins";

type Call = (
  method: string,
  value?: string | Uint8Array,
  seconds?: number,
) => string;
let engine: Promise<Call> | undefined;
async function load() {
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
    go.importObject,
  );
  void go.run(result.instance);
  if (!scope.spectrumDMR) throw Error("DMR WASM did not initialize");
  return scope.spectrumDMR;
}
export async function dmrPlugin(
  s: Settings,
  input?: DecoderInput,
): Promise<DecoderPlugin> {
  if (
    (input?.sampleRate ?? s.sampleRate) !== 2400000 ||
    (input?.format ?? "cu8") !== "cu8"
  )
    throw Error("DMR requires 2.4 MSPS CU8");
  const [call] = await Promise.all([
    (engine ??= load()),
    initCore(),
    initVoice(),
  ]);
  const o = s.dmr;
  const error = call(
    "start",
    JSON.stringify({
      classify: o.classify,
      network: o.network,
      groupNetwork: o.groupNetwork,
    }),
  );
  if (error) throw Error(error);
  const taps = 1201,
    decimation = 50,
    groupDelay = (taps - 1) / 2;
  const front = new Channelizer(s.channel - s.center, 6250, taps, decimation);
  const history = new History(o, s.channel);
  const fast = !!input?.replay?.fast;
  const voice = new VoiceTracker(s.channel, fast, o.retention, o.limit);
  let output: DecoderEvent[] = [];
  let firstSample = 0;
  let now = 0,
    origin: number | undefined,
    reference = input?.referenceTime,
    last = -Infinity,
    wall = -Infinity,
    processingMs = 0;
  function decode(samples?: Uint8Array) {
    const end = !samples;
    const raw = call(end ? "flush" : "feed", samples, now - (origin ?? 0));
    if (raw) {
      if (!raw.startsWith("[")) throw Error(raw);
      for (const { Audio, Voice, ...e } of JSON.parse(raw) as (DmrEvent & {
        Audio?: string;
        Voice?: VoiceInfo;
      })[]) {
        // FIR group delay minus the initial decimation phase, in input samples.
        const delay = (groupDelay - (decimation - 1)) / 2400000;
        e.At = Math.max(
          0,
          e.At + (origin ?? 0) - (e.Burst === "Assembly" ? 0 : delay),
        );
        if (Voice) {
          const audio = voice.receive(e, Voice, Audio, now, firstSample);
          if (audio) output.push(audio);
        }
        history.add(e, reference);
      }
    }
  }
  function publish(end: boolean): DecoderEvent[] {
    const events = output;
    output = [];
    if (
      !end &&
      (now - last < 0.33 ||
        (input?.replay?.fast && performance.now() - wall < 180))
    )
      return events;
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
          calls: voice.snapshot(now, end),
          fast,
          frequency: s.channel,
          referenceTime: reference,
          source: input?.replay ? "replay" : "live",
          processingMs,
          bursts: history.bursts,
          packets: history.packets,
          rejected: history.rejected,
          protected: history.protected,
          observations: [...history.observations],
          events: [...history.events],
        },
      },
    ];
  }
  return {
    process(iq, first) {
      const start = performance.now();
      firstSample = first;
      origin ??= first / 2400000;
      if (!reference && !input?.replay)
        reference = new Date(
          Date.now() - (first + iq.length / 2) / 2400,
        ).toISOString();
      const data = front.process(iq);
      now = (first + iq.length / 2) / 2400000;
      decode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      processingMs += performance.now() - start;
      return publish(false);
    },
    finish() {
      // At EOF the final 600 input samples are still in the linear-phase
      // FIR. Drain just that delay with neutral IQ, without advancing RF time.
      if (origin !== undefined) {
        const tail = front.process(new Uint8Array(groupDelay * 2).fill(128));
        decode(new Uint8Array(tail.buffer, tail.byteOffset, tail.byteLength));
      }
      decode();
      return publish(true);
    },
    dispose() {
      voice.dispose();
      front.free();
      call("close");
    },
  };
}

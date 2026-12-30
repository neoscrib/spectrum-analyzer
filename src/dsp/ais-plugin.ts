import {iqStride, iqFormatCode} from "../meteor/input";
import createAis from "../wasm-ais/ais";
import wasmUrl from "../wasm-ais/ais.wasm?url";
import type {Settings} from "../model";
import type {DecoderInput} from "../meteor/model";
import type {DecoderPlugin} from "./plugins";
import type {DecoderEvent} from "../types";
import type {AisRawFrame, AisStats} from "../ais/model";
import {aisPosition, VesselTracker} from "../ais/tracker";
import {parseAis} from "../ais/parse";

export const aisPlugin = async (
  s: Settings,
  input?: DecoderInput
): Promise<DecoderPlugin> => {
  const rate = input?.sampleRate ?? s.sampleRate;
  const format = input?.format ?? "cu8";
  const native = await createAis({locateFile: () => wasmUrl});
  const receiver = native._ais_init(
    rate,
    s.center,
    iqFormatCode(format),
    {both: 3, A: 1, B: 2}[s.ais.channels]
  );
  if (!receiver) {
    throw Error(
      "AIS needs both selected channels inside the IQ passband; dual-channel input must be at least 96 kSPS."
    );
  }
  const pointer = native._malloc(65536 * 8);
  if (!pointer) {
    native._ais_free(receiver);
    throw Error("AIS input allocation failed.");
  }
  const tracker = new VesselTracker(s.ais);
  const stride = iqStride(format);
  let next: number | undefined;
  let now = 0;
  let last = -Infinity;
  let lastWall = -Infinity;
  let processingMs = 0;
  let referenceTime = input?.referenceTime;
  const ingest = () => {
    const frames: AisRawFrame[] = JSON.parse(
      native.UTF8ToString(native._ais_take(receiver))
    );
    frames.sort(
      (a, b) => a.sample - b.sample || a.channel.localeCompare(b.channel)
    );
    for (const frame of frames) {
      tracker.ingest(parseAis(frame));
    }
  };
  const publish = (force = false): DecoderEvent[] => {
    if (
      !force &&
      (now - last < 0.5 ||
        (input?.replay?.fast && performance.now() - lastWall < 200))
    ) {
      return [];
    }
    const vessels = tracker.snapshot(now);
    const stats: AisStats = {
      ...JSON.parse(native.UTF8ToString(native._ais_stats(receiver))),
      processingMs,
      byType: {...tracker.byType},
      unique: tracker.unique,
      active: vessels.length,
      positioned: vessels.filter((v) => aisPosition(v, now, s.ais)).length,
      evicted: tracker.evicted,
      malformed: tracker.malformed
    };
    last = now;
    lastWall = performance.now();
    return [
      {
        type: "telemetry",
        protocol: "ais",
        batch: {
          seconds: now,
          vessels,
          messages: [...tracker.messages],
          stats,
          source: input?.replay ? "replay" : "live",
          referenceTime,
          input: {
            sampleRate: rate,
            center: s.center,
            format,
            metadata: input?.metadata,
            uniqueCapped: tracker.uniqueCapped
          }
        }
      }
    ];
  };
  return {
    process(iq, firstSample) {
      const start = performance.now();
      if (next !== undefined && firstSample !== next) {
        if (firstSample < next) {
          tracker.clear();
        } else {
          tracker.discontinuity();
        }
      }
      if (!referenceTime && !input?.replay) {
        referenceTime = new Date(
          Date.now() - (firstSample / rate) * 1000
        ).toISOString();
      }
      if (iq.length > 65536 * stride) {
        throw Error("AIS IQ block exceeds bounded input size.");
      }
      native.HEAPU8.set(iq, pointer);
      if (!native._ais_process(receiver, pointer, iq.length, firstSample)) {
        throw Error("Invalid AIS IQ block or sample timestamp.");
      }
      ingest();
      next = firstSample + iq.length / stride;
      now = next / rate;
      processingMs += performance.now() - start;
      return publish();
    },
    finish() {
      ingest();
      return publish(true);
    },
    dispose() {
      native._free(pointer);
      native._ais_free(receiver);
    }
  };
};

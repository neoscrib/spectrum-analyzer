import type {Settings} from "../model";
import type {DecoderInput} from "../meteor/model";
import type {DecoderEvent} from "../types";
import type {DecoderPlugin} from "./plugins";
import * as native from "../wasm/goes";
import {Assembler} from "../goes/assembler";
import {iqFormatCode, iqStride} from "../meteor/input";

export const goesPlugin = async (
  s: Settings,
  input?: DecoderInput
): Promise<DecoderPlugin> => {
  await native.default();
  const rate = input?.sampleRate ?? s.sampleRate;
  const format = input?.format ?? "cu8";
  const rx = new native.GoesReceiver(
    rate,
    s.channel - s.center,
    iqFormatCode(format)
  );
  const assembler = new Assembler(native);
  let seconds = 0;
  let last = -1;
  let constellation = new Float32Array(0) as Float32Array;
  const decode = (data: Uint8Array): DecoderEvent[] => {
    assembler.push(rx.process(data), seconds);
    if (data.length && !assembler.hasFiles && seconds - last < 0.25) {
      return [];
    }
    last = seconds;
    if (data.length) {
      constellation = rx.constellation();
    }
    return [
      {
        type: "telemetry",
        protocol: "goes",
        batch: {
          ...assembler.take(),
          source: input?.replay ? "replay" : "live",
          seconds,
          rate,
          valid: rx.valid(),
          rejected: rx.rejected(),
          corrected: rx.corrected(),
          viterbi: rx.viterbi_errors(),
          offset: rx.carrier_hz(),
          quality: rx.quality(),
          locked: rx.locked(),
          constellation: constellation.slice()
        }
      }
    ];
  };
  return {
    process(iq, first) {
      seconds = (first + iq.length / iqStride(format)) / rate;
      return decode(iq);
    },
    finish: () => decode(new Uint8Array()),
    dispose: () => rx.free()
  };
};

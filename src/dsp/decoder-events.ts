import type {DecoderEvent} from "../types";

/** Only owned outputs cross realms; input buffers return to capture unchanged. */
export const decoderTransfers = (events: DecoderEvent[]): ArrayBuffer[] => {
  return events.flatMap((e): ArrayBuffer[] => {
    if (e.type === "telemetry" && e.protocol === "goes") {
      return [
        e.batch.constellation.buffer as ArrayBuffer,
        ...e.batch.products.map((f) => f.data.buffer as ArrayBuffer),
        ...e.batch.strips.map((s) => s.pixels.buffer as ArrayBuffer)
      ];
    }
    if (e.type === "audio" || e.type === "speech-audio") {
      return [e.samples.buffer as ArrayBuffer];
    }
    if (e.type === "spectrum") {
      return [e.multiplex.bins.buffer as ArrayBuffer];
    }
    if (e.type === "image") {
      return [e.image.pixels.buffer as ArrayBuffer];
    }
    if (e.type === "telemetry" && e.protocol === "meteor") {
      return [e.constellation.buffer as ArrayBuffer];
    }
    return [];
  });
};

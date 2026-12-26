import type { DecoderEvent } from "../types";
/** Only owned outputs cross realms; input buffers return to capture unchanged. */
export function decoderTransfers(events: DecoderEvent[]): ArrayBuffer[] {
  return events.flatMap((e): ArrayBuffer[] =>
    e.type === "telemetry" && e.protocol === "goes"
      ? [
          e.batch.constellation.buffer as ArrayBuffer,
          ...e.batch.products.map((f) => f.data.buffer as ArrayBuffer),
          ...e.batch.strips.map((s) => s.pixels.buffer as ArrayBuffer),
        ]
      : e.type === "audio" || e.type === "speech-audio"
        ? [e.samples.buffer as ArrayBuffer]
        : e.type === "spectrum"
          ? [e.multiplex.bins.buffer as ArrayBuffer]
          : e.type === "image"
            ? [e.image.pixels.buffer as ArrayBuffer]
            : e.type === "telemetry" && e.protocol === "meteor"
              ? [e.constellation.buffer as ArrayBuffer]
              : [],
  );
}

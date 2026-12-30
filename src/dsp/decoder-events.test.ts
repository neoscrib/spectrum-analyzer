import {expect, it} from "vitest";
import {decoderTransfers} from "./decoder-events";

it("transfers the owned PCM buffer once and leaves metadata in the message", () => {
  const samples = Float32Array.of(1, 1);
  const transfer = decoderTransfers([
    {type: "audio", sampleRate: 48000, channels: 2, samples, firstSample: 7},
    {type: "selection", protocol: "nfm", id: null}
  ]);
  expect(transfer).toHaveLength(1);
  expect(transfer[0]).toBe(samples.buffer);
});

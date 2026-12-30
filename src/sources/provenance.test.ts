import {generatedReceiver} from "./provenance";
import {expect, it} from "vitest";
import {sourceDefaults} from "./model";
import {defaults} from "../model";
import {captureMetadata} from "../recording/model";

it("records source identity, original format/rate and conversion without claiming native high-bit-depth IQ", () => {
  const receiver = {
    ...sourceDefaults("soapy"),
    name: "Airspy",
    nativeRate: 6e6
  };
  const global = JSON.parse(
    captureMetadata(
      {
        filename: "radio.cu8",
        settings: defaults,
        source: "live",
        startedAt: "2026-11-25T00:00:00Z",
        receiver
      },
      4800000,
      "stop"
    )
  ).global;
  expect(global["core:hw"]).toBe("Airspy (WebSocket)");
  expect(global["spectrum:receiver"].nativeRate).toBe(6e6);
  expect(global["core:datatype"]).toBe("cu8");
  expect(global["core:description"]).toContain("8-bit quantization");
});

it("marks generated receiver metadata only for an explicit flag", () => {
  expect(
    generatedReceiver({receiver: {name: "test", generated: "true"}})
  ).toBeUndefined();
  expect(generatedReceiver({receiver: {name: "test", generated: true}})).toBe(
    "test"
  );
  expect(generatedReceiver({receiver: {generated: true}})).toBe(
    "generated receiver"
  );
});

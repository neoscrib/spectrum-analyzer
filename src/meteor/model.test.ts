import {expect, it} from "vitest";
import {defaults, binRange} from "../model";
import {captureMetadata} from "../recording/model";
import {importMeteorProfile} from "./profile";

it("maps single-capture Spectrum SigMF data without applying decoder filtering to IQ", () => {
  const settings = {
    ...defaults,
    decoder: "meteor" as const,
    center: 137750000,
    channel: 137900000,
    bandwidth: 180000
  };
  const metadata = JSON.parse(
    captureMetadata(
      {
        filename: "meteor.cu8",
        settings,
        source: "live",
        startedAt: "2026-11-24T12:00:00Z"
      },
      4800000,
      "Stopped"
    )
  );
  expect(importMeteorProfile(metadata, settings)).toMatchObject({
    sampleRate: 2400000,
    format: "cu8",
    settings: {center: 137750000, channel: 137900000},
    options: {frequencyOffsetHz: 0}
  });
  expect(() =>
    importMeteorProfile(
      {...metadata, captures: [...metadata.captures, ...metadata.captures]},
      settings
    )
  ).toThrow(/single-capture/);
});

it("uses the actual replay sample rate when cropping FFT bins", () => {
  expect(binRange(0, 100, 8192, 187500, 187500)).toEqual([0, 82]);
  expect(binRange(0, 100, 8192, 93750, 187500)).toEqual([2048, 2089]);
});

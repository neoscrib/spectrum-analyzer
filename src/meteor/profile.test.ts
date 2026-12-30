import {expect, it} from "vitest";
import {defaults} from "../model";
import {captureMetadata} from "../recording/model";
import {importMeteorProfile} from "./profile";

it("records and restores Meteor mode, tuning bias and reacquisition with IQ metadata", () => {
  const settings = {
    ...defaults,
    decoder: "meteor" as const,
    center: 137750000,
    channel: 137900000,
    bandwidth: 180000,
    meteor: {
      ...defaults.meteor,
      satellite: 57166,
      frequencyBiasHz: -2607,
      carrierLimitHz: 200,
      reacquireSeconds: 1
    }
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
  expect(importMeteorProfile(metadata, defaults)).toMatchObject({
    sampleRate: 2400000,
    format: "cu8",
    settings: {
      channel: 137900000,
      meteor: {satellite: 57166, mode: "oqpsk", nrzm: true}
    },
    options: {
      frequencyOffsetHz: -2607,
      carrierLimitHz: 200,
      reacquireSeconds: 1
    }
  });
});

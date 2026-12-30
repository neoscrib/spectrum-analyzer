import {it, expect} from "vitest";
import {defaults} from "../model";
import {passNote} from "./report";
import {image, info} from "./library.fixture";

it("uses actual capture settings for a linked pass and labels a generated source", () => {
  const recorded = {
    ...info,
    settings: {...defaults, gain: 31, decoder: "meteor" as const}
  };
  const iq = {
    ...image,
    id: crypto.randomUUID(),
    type: "application/octet-stream",
    name: "signal.cu8",
    recording: {info: recorded, metadata: ""}
  };
  const report = passNote(
    {...recorded.settings, gain: 16},
    null,
    [image],
    iq,
    "replay"
  );
  expect(report).toMatchObject({
    folder: "Meteor-M",
    attachments: [image.id, iq.id],
    body: expect.stringContaining("31 dB gain")
  });
  expect(report).toMatchObject({
    body: expect.stringContaining("Generated IQ test")
  });
});

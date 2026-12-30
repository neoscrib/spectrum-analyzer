import {vi} from "vitest";
import {defaults} from "../model";
import type {Asset} from "./db";
import {assetMarkdown} from "./links";
import type {RecordingSink} from "../recording/model";

export const image: Asset = {
  id: crypto.randomUUID(),
  name: "scan [2].png",
  created: 10,
  type: "image/png",
  size: 12
};

export const note = {
  id: "a",
  title: "Satellites",
  body: assetMarkdown(image),
  folder: "Meteor-M/December",
  updated: 4
};

export const info = {
  settings: defaults,
  source: "test" as const,
  filename: "iq.cu8",
  startedAt: new Date().toISOString()
};

export const sink = (): RecordingSink => {
  return {
    mode: "library",
    filename: info.filename,
    capacity: 11,
    write: async () => {},
    close: async () => undefined,
    abort: vi.fn<() => Promise<void>>(async () => {}),
    saveMetadata: vi.fn<(data: string) => Promise<void>>(async () => {})
  };
};

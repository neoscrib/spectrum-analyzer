import {expect, it} from "vitest";
import {captureName} from "./model";
import {defaults} from "../model";

it("marks generated IQ filenames and keeps different captures unique", () => {
  const date = new Date("2026-12-01T00:00:00Z");
  const id = captureName(defaults, "test", date, "cs16");
  expect(id).toMatch(/GENERATED-.*2400k-.*\.cs16$/);
  expect(captureName(defaults, "test", date, "cs16")).not.toBe(id);
  expect(captureName(defaults, "live", date)).not.toContain("GENERATED");
});

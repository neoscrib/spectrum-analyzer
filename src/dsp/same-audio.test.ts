import {expect, it} from "vitest";
import {SameAudio} from "./same-audio";
import "../test/decoder";
import {defaults} from "../model";

it("loads the optional modem only when enabled and releases it on disable", async () => {
  const modem = new SameAudio(24000, "nfm", 162425000);
  expect(modem.active).toBe(false);
  await modem.configure({...defaults.same, enabled: true});
  expect(modem.active).toBe(true);
  await modem.configure({...defaults.same, enabled: false});
  expect(modem.process(new Float32Array(240), 0)).toEqual([]);
  expect(modem.active).toBe(false);
});

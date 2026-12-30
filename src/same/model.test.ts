import {expect, it} from "vitest";
import {sameDefaults} from "./model";
import {defaults} from "../model";

it("makes alert decoding opt-in and retains the tone setting on enable", () => {
  expect(defaults.same).toEqual({...sameDefaults, enabled: false});
  expect({...defaults.same, enabled: true}.attention).toBe(true);
});

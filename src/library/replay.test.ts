import {it, expect} from "vitest";
import {defaults} from "../model";
import {supportsReplay} from "./replay";
import {info} from "./library.fixture";

it("offers decoder replay only when supported", () => {
  expect(supportsReplay(info)).toBe(true);
  expect(
    supportsReplay({...info, settings: {...defaults, decoder: "ook"}})
  ).toBe(false);
  expect(
    supportsReplay({...info, settings: {...defaults, sampleRate: 10e6}})
  ).toBe(false);
});

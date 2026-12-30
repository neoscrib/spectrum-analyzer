import {expect, it} from "vitest";
import {editable, mhz} from "./search-range";
import {sourceDefaults} from "../sources/model";
import {defaults} from "../model";

it("clips the visible span to the receiver and preserves sub-kHz edges", () => {
  expect(
    editable({...defaults, center: 24e6, span: 2400000}, sourceDefaults("rtl"))
  ).toEqual({low: "24", high: "25.2"});
  expect(mhz(461175001)).toBe("461.175001");
});

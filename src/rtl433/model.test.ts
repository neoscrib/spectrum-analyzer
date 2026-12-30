import {expect, it} from "vitest";
import {rtl433Defaults, validateRtl433} from "./model";

it("accepts automatic levels and rejects invalid thresholds and protocol indices", () => {
  expect(() => validateRtl433(rtl433Defaults)).not.toThrow();
  for (const level of [-61, 0, NaN]) {
    expect(() => validateRtl433({...rtl433Defaults, level})).toThrow(
      "threshold"
    );
  }
  expect(() => validateRtl433({...rtl433Defaults, protocol: 0})).toThrow(
    "protocol"
  );
});

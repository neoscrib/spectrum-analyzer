import {expect, it} from "vitest";
import {mhz, spanLabel} from "./frequency-format";

it("keeps fractional channels and switches units at a megahertz", () => {
  expect(mhz(462562500)).toBe("462.5625");
  expect(spanLabel(25000)).toBe("25 kHz");
  expect(spanLabel(1000000)).toBe("1.0 MHz");
});

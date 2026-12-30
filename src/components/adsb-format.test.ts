import {expect, it} from "vitest";
import {formatAdsbNumber} from "./adsb-format";

it("rounds altitude to whole feet without inventing missing altitude", () => {
  expect(formatAdsbNumber(undefined)).toBe("—");
  expect(formatAdsbNumber(307.9)).toBe("308");
});

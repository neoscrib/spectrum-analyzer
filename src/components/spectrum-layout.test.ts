import {expect, it} from "vitest";
import {spectrumLayout} from "./spectrum-layout";

it("places the RF limits and clips levels to the displayed range", () => {
  const {xFor, yFor, left, right, top, chartBottom} = spectrumLayout(
    900,
    540,
    1.5,
    -100,
    {span: 25000, center: 162425000}
  );
  expect(xFor(162412500)).toBe(left);
  expect(xFor(162437500)).toBe(right);
  expect(yFor(-1)).toBe(top);
  expect(yFor(-140)).toBe(chartBottom);
  expect(yFor(-55)).toBe((top + chartBottom) / 2);
});

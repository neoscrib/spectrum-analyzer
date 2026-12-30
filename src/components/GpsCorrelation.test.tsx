// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {peak} from "../gps/model.fixture";
import {GpsCorrelation} from "./GpsCorrelation";

it("reports the detection threshold and positions the peak at half a code period", () => {
  const ui = render(
    <GpsCorrelation peak={peak} period={1023} rate={2400000} />
  );
  const chart = ui.getByRole("img", {name: /PRN 12.*threshold 10.00/});
  expect(chart.querySelector('path[d="M347 24V151"]')).toBeTruthy();
});

// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {fix, batch} from "../gps/model.fixture";
import {GpsPosition} from "./GpsPosition";

it("renders decoded coordinates and converts clock bias to microseconds", () => {
  const ui = render(<GpsPosition fix={fix} batch={batch} active l2={false} />);
  expect(ui.getByText("45.125000°")).toBeTruthy();
  expect(ui.getByText("-93.250000°")).toBeTruthy();
  expect(ui.getByText("10.000 µs")).toBeTruthy();
});

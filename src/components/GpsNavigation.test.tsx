// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";

import {GpsNavigation} from "./GpsNavigation";

it("distinguishes the L2C message interval from the shorter L1 subframe interval", () => {
  const ui = render(<GpsNavigation batch={null} l2 />);
  expect(ui.getByText(/12-second CNAV/)).toBeTruthy();
  ui.rerender(<GpsNavigation batch={null} l2={false} />);
  expect(ui.getByText(/six seconds/)).toBeTruthy();
  expect(ui.queryByText(/12-second CNAV/)).toBeNull();
});

// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {PlotRefresh} from "./PlotRefresh";

it("submits a numeric rate with the correct plot label", () => {
  const change = vi.fn<() => void>();
  const ui = render(<PlotRefresh fps={0} onChange={change} />);
  fireEvent.change(ui.getByLabelText("Spectrum and waterfall refresh rate"), {
    target: {value: "30"}
  });
  expect(change).toHaveBeenCalledWith(30);
});

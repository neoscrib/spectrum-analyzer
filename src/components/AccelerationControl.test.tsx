// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {AccelerationControl} from "./AccelerationControl";

it("accepts an explicit CPU selection", () => {
  const change = vi.fn<() => void>();
  const ui = render(
    <AccelerationControl
      value="auto"
      speechEnabled={false}
      disabled={false}
      onChange={change}
    />
  );
  fireEvent.change(ui.getByRole("combobox"), {target: {value: "cpu"}});
  expect(change).toHaveBeenCalledWith("cpu");
});

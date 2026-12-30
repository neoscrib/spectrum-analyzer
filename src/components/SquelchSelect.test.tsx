// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {SquelchSelect} from "./SquelchSelect";

it("maps the monitor-noise choice to a disabled squelch", () => {
  const change = vi.fn<() => void>();
  const ui = render(<SquelchSelect value={-60} onChange={change} />);
  fireEvent.change(ui.getByRole("combobox"), {target: {value: "off"}});
  expect(change).toHaveBeenCalledWith(null);
});

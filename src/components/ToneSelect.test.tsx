// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {ToneSelect} from "./ToneSelect";

it("preserves inverted DCS and leading zeroes", () => {
  const change = vi.fn<() => void>();
  const ui = render(<ToneSelect value={null} onChange={change} />);
  fireEvent.change(ui.getByRole("combobox"), {target: {value: "dcs:023:I"}});
  expect(change).toHaveBeenCalledWith({
    type: "dcs",
    code: "023",
    inverted: true
  });
});

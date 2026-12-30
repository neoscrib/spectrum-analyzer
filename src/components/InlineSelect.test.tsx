// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";

import {InlineSelect} from "./InlineSelect";

it("forwards the accessible name, disabled state and selected value", () => {
  const ui = render(
    <InlineSelect disabled aria-label="Mode" defaultValue="fm">
      <option value="am">AM</option>
      <option value="fm">FM</option>
    </InlineSelect>
  );
  expect(ui.getByRole("combobox", {name: "Mode"})).toBe(
    ui.getByDisplayValue("FM")
  );
  expect(ui.getByRole("combobox").hasAttribute("disabled")).toBe(true);
});

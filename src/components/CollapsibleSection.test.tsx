// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {CollapsibleSection} from "./CollapsibleSection";

it("keeps child inputs mounted and out of the accessibility tree while collapsed", () => {
  const ui = render(
    <CollapsibleSection title="Receiver" mobileOnly={false}>
      <input aria-label="Frequency" />
    </CollapsibleSection>
  );
  const btn = ui.getByRole("button", {name: "Receiver"});
  fireEvent.change(ui.getByRole("textbox"), {target: {value: "99.5"}});
  fireEvent.click(btn);
  expect(btn.getAttribute("aria-expanded")).toBe("false");
  expect(ui.queryByRole("textbox")).toBeNull();
  fireEvent.click(btn);
  expect(ui.getByDisplayValue("99.5")).toBeTruthy();
});

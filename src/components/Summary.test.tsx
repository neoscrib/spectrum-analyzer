// @vitest-environment jsdom
import {expect, it} from "vitest";
import {fireEvent, render} from "@testing-library/react";
import {Summary} from "./Summary";

it("retains native disclosure behavior for the icon and label without changing a nested disclosure", () => {
  const ui = render(
    <details>
      <Summary>Receiver settings</Summary>
      <details>
        <Summary>Advanced</Summary>
      </details>
    </details>
  );
  const outer = ui.getByText("Receiver settings").closest("details");
  const inner = ui.getByText("Advanced").closest("details");
  const icon = ui.container.querySelector("summary > svg");
  if (!icon) {
    throw new Error("Expected a disclosure chevron");
  }
  expect(icon.getAttribute("aria-hidden")).toBe("true");
  fireEvent.click(icon);
  expect(outer?.open).toBe(true);
  expect(inner?.open).toBe(false);
  fireEvent.click(ui.getByText("Advanced"));
  fireEvent.click(ui.getByText("Receiver settings"));
  expect(outer?.open).toBe(false);
  expect(inner?.open).toBe(true);
});

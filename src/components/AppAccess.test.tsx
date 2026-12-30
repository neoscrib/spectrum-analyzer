// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import "../test/dialog";
import {AppAccess} from "./AppAccess";

it("shows development install guidance without registering an offline worker", () => {
  const ui = render(<AppAccess canUpdate />);
  fireEvent.click(ui.getByText("Install app"));
  expect(ui.getByRole("dialog").textContent).toContain("development");
});

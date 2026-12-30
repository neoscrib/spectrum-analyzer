// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import "../test/dialog";
import {DevelopmentAppAccess} from "./DevelopmentAppAccess";

it("dismisses the development install dialog from its named control", () => {
  const ui = render(<DevelopmentAppAccess />);
  fireEvent.click(ui.getByText("Install app"));
  fireEvent.click(ui.getByLabelText("Close app options"));
  expect(ui.queryByRole("dialog")).toBeNull();
});

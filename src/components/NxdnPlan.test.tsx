// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {fireEvent, render} from "@testing-library/react";
import {NxdnPlan} from "./NxdnPlan";

it("validates MHz and RAN, shows skipped channels and locks the plan during replay", () => {
  const onApply = vi.fn<() => Promise<boolean>>(async () => true);
  const props = {
    options: {channels: [130100000], ran: null},
    channels: [100106250],
    onApply
  };
  const ui = render(<NxdnPlan {...props} fixed={false} />);
  expect(ui.getByText(/Outside capture/).textContent).toContain("130.10000");
  fireEvent.click(ui.getByText(/Channel plan & RAN/));
  const input = ui.getByLabelText(/Additional frequencies/);
  const apply = ui.getByRole("button", {name: "Apply channel plan"});
  fireEvent.change(input, {target: {value: "bad"}});
  fireEvent.click(apply);
  expect(ui.getByRole("alert").textContent).toContain("MHz");
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.change(input, {target: {value: "100.11875, 100.13125"}});
  fireEvent.change(ui.getByLabelText("RAN filter"), {target: {value: "6"}});
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith({
    channels: [100118750, 100131250],
    ran: 6
  });

  ui.rerender(<NxdnPlan {...props} fixed />);
  expect(input.hasAttribute("disabled")).toBe(true);
  expect(apply.hasAttribute("disabled")).toBe(true);
});

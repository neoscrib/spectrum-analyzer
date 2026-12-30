// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {fireEvent, render, waitFor} from "@testing-library/react";
import {defaults} from "../model";
import {DmrMonitor} from "./DmrMonitor";

it("applies independent downlinks, identifies skipped frequencies and preserves the list during following", async () => {
  const onApply = vi.fn<() => Promise<boolean>>(async () => true);
  const dmr = {...defaults.dmr, channels: [438800000, 445500000]};
  const settings = {...defaults, dmr, channel: 438500000};
  const props = {
    settings,
    monitored: [438500000, 438800000],
    onApply,
    disabled: false
  };
  const ui = render(<DmrMonitor {...props} />);
  fireEvent.click(ui.getByText(/Additional frequencies · 2 of 3 in capture/));
  expect(ui.getByText(/Outside capture/).textContent).toContain("445.5000");
  const input = ui.getByLabelText("Additional frequencies (MHz)");
  const apply = ui.getByRole("button", {name: "Apply frequencies"});
  fireEvent.change(input, {target: {value: "bad"}});
  fireEvent.click(apply);
  expect(ui.getByRole("alert").textContent).toContain("MHz");
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.change(input, {target: {value: "438.5, 438.51875, 438.51875"}});
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledWith({...dmr, channels: [438518750]});
  await waitFor(() => expect(input).toHaveProperty("value", "438.51875"));
  fireEvent.change(input, {target: {value: ""}});
  fireEvent.click(apply);
  expect(onApply).toHaveBeenLastCalledWith({...dmr, channels: []});
  await waitFor(() => expect(input).toHaveProperty("value", ""));
  ui.rerender(<DmrMonitor {...props} disabled />);
  expect(input).toHaveProperty("disabled", true);
  const capacity = {
    enabled: true,
    color: null,
    repeaters: [{number: 2, hz: settings.channel}]
  };
  ui.rerender(
    <DmrMonitor
      {...props}
      settings={{...settings, dmr: {...dmr, capacity}}}
      monitored={undefined}
    />
  );
  expect(apply).toHaveProperty("disabled", true);
  expect(ui.getByText(/Paused for Capacity Plus/)).toBeTruthy();
});

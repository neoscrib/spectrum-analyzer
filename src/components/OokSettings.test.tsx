// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {ookDefaults} from "../ook/model";
import {OokSettings} from "./OokSettings";

it("keeps a manual threshold in the draft until applied", () => {
  const apply = vi.fn<() => Promise<boolean>>();
  const ui = render(
    <OokSettings options={ookDefaults} busy={false} onApply={apply} />
  );
  fireEvent.change(ui.getByLabelText("OOK threshold mode"), {
    target: {value: "manual"}
  });
  fireEvent.change(ui.getByLabelText("OOK threshold dBFS"), {
    target: {value: "-37"}
  });
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(ui.getByText("Apply OOK settings"));
  expect(apply).toHaveBeenCalledWith({...ookDefaults, threshold: -37});
});

import type {OokOptions} from "../ook/model";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {capture, pwm} from "../ook/model.fixture";
import {OokPanel} from "./OokPanel";

it("clears retained bursts and disables clearing when none remain", () => {
  const clear = vi.fn<() => void>();
  const view = (empty: boolean) => (
    <OokPanel
      status={null}
      captures={empty ? [] : [capture]}
      options={pwm}
      active
      test
      busy={false}
      onApply={vi.fn<(o: OokOptions) => Promise<boolean>>()}
      onClear={clear}
    />
  );
  const ui = render(view(false));
  fireEvent.click(ui.getByText("Clear bursts"));
  expect(clear).toHaveBeenCalledOnce();
  ui.rerender(view(true));
  expect(ui.getByText("Clear bursts")).toHaveProperty("disabled", true);
  expect(ui.getByText(/No bursts yet/)).toBeTruthy();
});

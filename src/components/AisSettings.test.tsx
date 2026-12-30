// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {maritime} from "../test/tracking";
import {aisDefaults} from "../ais/model";

import {AisSettings} from "./AisSettings";

it("refuses incomplete locations and locks edits during IQ replay", () => {
  const onApply = vi.fn<(o: typeof aisDefaults) => Promise<void>>();
  const setError = vi.fn<(s: React.SetStateAction<string>) => void>();
  const view = (active: boolean) => (
    <AisSettings
      b={maritime}
      o={aisDefaults}
      active={active}
      busy={false}
      setError={setError}
      onApply={onApply}
    />
  );
  const ui = render(view(false));
  fireEvent.change(ui.getByLabelText("AIS receiver latitude"), {
    target: {value: "45"}
  });
  fireEvent.click(ui.getByText("Save AIS settings"));
  expect(onApply).not.toHaveBeenCalled();
  expect(setError).toHaveBeenCalledWith(
    expect.stringContaining("both receiver")
  );
  ui.rerender(view(true));
  expect(ui.getByText("Apply & restart AIS").hasAttribute("disabled")).toBe(
    true
  );
});

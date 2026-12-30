// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";

import {DmrOptionsForm} from "./DmrOptionsForm";

it("updates application recognition without changing channel settings", () => {
  const onApply = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
  const ui = render(
    <DmrOptionsForm
      settings={defaults}
      onApply={onApply}
      busy={false}
      active={false}
      replay={null}
    />
  );
  fireEvent.click(ui.getByLabelText("Identify applications"));
  fireEvent.click(ui.getByText("Apply DMR settings"));
  expect(onApply).toHaveBeenCalledWith({...defaults.dmr, classify: false});
});

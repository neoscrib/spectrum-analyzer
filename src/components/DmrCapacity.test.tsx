// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {radio, rest} from "../dmr/discovery.fixture";
import type {AcquireSurvey} from "../dmr/discovery";
import {DmrCapacity} from "./DmrCapacity";

it("applies an explicit repeater number in MHz to the tuned frequency without retuning", () => {
  const apply = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
  const ui = render(
    <DmrCapacity
      receiver={radio}
      onAcquire={vi.fn<AcquireSurvey>()}
      options={defaults.dmr}
      channel={rest}
      batch={null}
      active={false}
      fixed={false}
      disabled={false}
      onApply={apply}
    />
  );
  fireEvent.change(ui.getByLabelText("Repeater 1 downlink MHz"), {
    target: {value: "461.175"}
  });
  fireEvent.click(ui.getByLabelText("Follow Capacity Plus"));
  fireEvent.click(ui.getByText("Apply channel plan"));
  expect(apply).toHaveBeenCalledWith(
    expect.objectContaining({
      capacity: expect.objectContaining({
        enabled: true,
        repeaters: [{number: 1, hz: rest}]
      })
    })
  );
});

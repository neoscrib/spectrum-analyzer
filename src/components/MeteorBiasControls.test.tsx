// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {MeteorBiasControls} from "./MeteorBiasControls";

it("forwards a live switch from automatic to manual estimation", () => {
  const command = vi.fn<() => void>();
  const ui = render(
    <MeteorBiasControls
      status={undefined}
      active
      busy={false}
      automatic
      doppler
      onCommand={command}
      canEstimateFile={false}
      onEstimateFile={vi.fn<() => void>()}
    />
  );
  fireEvent.click(ui.getByLabelText("Automatically adjust frequency bias"));
  expect(command).toHaveBeenCalledWith({action: "auto", enabled: false});
});

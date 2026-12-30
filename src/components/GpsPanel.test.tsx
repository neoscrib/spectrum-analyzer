import type {IqReplayRequest} from "../recording/replay";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";

import {GpsPanel} from "./GpsPanel";

it("rejects duplicate PRNs before restarting the decoder", () => {
  const apply = vi.fn<() => Promise<void>>();
  const ui = render(
    <ReplayFilesProvider>
      <GpsPanel
        batch={null}
        settings={defaults}
        active
        busy={false}
        replay={null}
        onApply={apply}
        onReplay={vi.fn<(request: IqReplayRequest) => Promise<void>>()}
        onStop={vi.fn<() => Promise<void>>()}
      />
    </ReplayFilesProvider>
  );
  fireEvent.change(ui.getByLabelText("GPS PRNs"), {target: {value: "1,1"}});
  fireEvent.click(ui.getByText("Apply & restart GPS"));
  expect(ui.getByText(/distinct/)).toBeTruthy();
  expect(apply).not.toHaveBeenCalled();
});

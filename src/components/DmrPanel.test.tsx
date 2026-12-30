import type {DmrControls} from "../dmr/model";
import type {IqReplayRequest} from "../recording/replay";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent, within} from "@testing-library/react";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";
import "../test/map";
import {batch} from "../dmr/model.fixture";
import {radio} from "../dmr/discovery.fixture";
import type {AcquireSurvey} from "../dmr/discovery";
import {DmrPanel} from "./DmrPanel";

it("connects a replay position to the fleet inspector while retaining packet detail", () => {
  const ui = render(
    <ReplayFilesProvider>
      <DmrPanel
        receiver={radio}
        onAcquire={vi.fn<AcquireSurvey>()}
        fixed
        playing={false}
        onControls={vi.fn<(controls: DmrControls) => void>()}
        batch={batch}
        settings={defaults}
        active
        busy={false}
        replay={null}
        onApply={vi.fn<() => Promise<boolean>>()}
        onReplay={vi.fn<(request: IqReplayRequest) => Promise<void>>()}
        onStop={vi.fn<() => Promise<void>>()}
      />
    </ReplayFilesProvider>
  );
  expect(ui.getByTestId("dmr-layers").textContent).toContain("LRRP");
  fireEvent.click(
    within(ui.getByTestId("dmr-fleet")).getByRole("button", {name: "25"})
  );
  expect(ui.getByTestId("dmr-entity").textContent).toContain("LRRP");
});

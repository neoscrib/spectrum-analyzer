import type {DmrControls} from "../dmr/model";
import type {IqReplayRequest} from "../recording/replay";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent, within} from "@testing-library/react";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";
import "../test/map";
import {batch, voice} from "../dmr/model.fixture";
import {radio} from "../dmr/discovery.fixture";
import type {AcquireSurvey} from "../dmr/discovery";
import {DmrPanel} from "./DmrPanel";

it("inspects replay packets and keeps recorded call frequencies when the live list returns", () => {
  const panel = (active: boolean) => {
    const frequency = 438800000;
    const dmr = active
      ? {...defaults.dmr, channels: [frequency]}
      : defaults.dmr;
    return (
      <ReplayFilesProvider>
        <DmrPanel
          receiver={radio}
          onAcquire={vi.fn<AcquireSurvey>()}
          fixed={active}
          playing={false}
          onControls={vi.fn<(controls: DmrControls) => void>()}
          batch={{
            ...batch,
            monitoredHz: [batch.frequency, frequency],
            calls: [{...voice, frequency, Lane: 4, End: true}]
          }}
          settings={{
            ...defaults,
            decoder: "dmr",
            dmr,
            channel: batch.frequency,
            center: 438400000,
            bandwidth: 12500
          }}
          active={active}
          busy={false}
          replay={null}
          onApply={vi.fn<() => Promise<boolean>>()}
          onReplay={vi.fn<(request: IqReplayRequest) => Promise<void>>()}
          onStop={vi.fn<() => Promise<void>>()}
        />
      </ReplayFilesProvider>
    );
  };
  const ui = render(panel(true));
  expect(
    ui.getByText("Additional frequencies · 2 of 2 in capture")
  ).toBeTruthy();
  expect(ui.getByTestId("dmr-layers").textContent).toContain("LRRP");
  fireEvent.click(
    within(ui.getByTestId("dmr-fleet")).getByRole("button", {name: "25"})
  );
  expect(ui.getByTestId("dmr-entity").textContent).toContain("LRRP");
  ui.rerender(panel(false));
  expect(ui.getByText("Additional frequencies · Off")).toBeTruthy();
  expect(
    ui.getByRole("table", {name: "Recent DMR calls"}).textContent
  ).toContain("438.8000 MHz · Slot 2");
});

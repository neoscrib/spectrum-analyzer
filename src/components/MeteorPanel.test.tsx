import type {NoteTarget} from "../library/db";
import type {MeteorOptions} from "../meteor/model";
import type {MeteorBiasCommand} from "../meteor/bias";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";
import "../test/meteor";
import {MeteorPanel, type MeteorReplayRequest} from "./MeteorPanel";

it("distinguishes idle from active reception before the first frame", () => {
  const view = (source: string) => (
    <ReplayFilesProvider>
      <MeteorPanel
        settings={defaults}
        passSettings={defaults}
        onNote={vi.fn<(target: NoteTarget) => void>()}
        status={null}
        images={[]}
        constellation={null}
        source={source}
        busy={false}
        replay={null}
        onApply={vi.fn<
          (options: MeteorOptions, frequency?: number) => Promise<boolean>
        >()}
        onReplay={vi.fn<(request: MeteorReplayRequest) => Promise<void>>()}
        onBiasControl={vi.fn<(command: MeteorBiasCommand) => void>()}
      />
    </ReplayFilesProvider>
  );
  const ui = render(view("idle"));
  expect(ui.getByText("Stopped")).toBeTruthy();
  ui.rerender(view("live"));
  expect(ui.getByText("Acquiring")).toBeTruthy();
});

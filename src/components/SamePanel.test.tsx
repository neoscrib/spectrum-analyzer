import type {IqReplayRequest} from "../recording/replay";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";

import {SamePanel} from "./SamePanel";

it("enabling EAS reception preserves attention tone detection", () => {
  const onOptions = vi.fn<() => void>();
  const ui = render(
    <ReplayFilesProvider>
      <SamePanel
        settings={defaults}
        queue={{current: []}}
        sessionKey={1}
        active={false}
        busy={false}
        onOptions={onOptions}
        onReplay={vi.fn<(request: IqReplayRequest) => Promise<void>>()}
        replay={null}
        onStop={vi.fn<() => Promise<void>>()}
      />
    </ReplayFilesProvider>
  );
  fireEvent.click(ui.getByRole("button", {name: "EAS / SAME"}));
  fireEvent.click(ui.getByLabelText("Decode EAS/SAME"));
  expect(onOptions).toHaveBeenCalledWith({enabled: true, attention: true});
});

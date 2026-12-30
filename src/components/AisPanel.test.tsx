// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {maritime} from "../test/tracking";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";

import {AisPanel} from "./AisPanel";

vi.mock("./TrackingMap", () => ({TrackingMap: () => null}));
it("links the selected vessel to its details and clears it when the stream resets", () => {
  const view = (full: boolean) => (
    <ReplayFilesProvider>
      <AisPanel
        batch={full ? maritime : null}
        settings={defaults}
        active={true}
        busy={false}
        replay={null}
        backlog={0}
        onApply={async () => {}}
        onReplay={async () => {}}
        onStop={async () => {}}
      />
    </ReplayFilesProvider>
  );
  const ui = render(view(true));
  fireEvent.click(ui.getByText("123456789"));
  expect(ui.getByText("Selected · MOON")).toBeTruthy();
  ui.rerender(view(false));
  expect(ui.queryByText("Selected · MOON")).toBeNull();
});

// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";

import {IqReplayControls} from "./IqReplayControls";

it("locks raw format and sample rate while a SigMF sidecar is selected", () => {
  const ui = render(
    <ReplayFilesProvider>
      <IqReplayControls
        settings={defaults}
        replay={null}
        active={false}
        busy={false}
        onReplay={async () => {}}
        onStop={async () => {}}
        label="GPS"
        className="gps"
      />
    </ReplayFilesProvider>
  );
  const meta = ui.getByLabelText("GPS replay metadata");
  fireEvent.change(meta, {
    target: {files: [new File(["{}"], "test.sigmf-meta")]}
  });
  expect(
    ui.getByLabelText("GPS replay sample rate").hasAttribute("disabled")
  ).toBe(true);
  expect(ui.getByLabelText("GPS replay format").hasAttribute("disabled")).toBe(
    true
  );
});

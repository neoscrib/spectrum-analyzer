// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";

import {DmrReplay} from "./DmrReplay";

it("rejects a local timestamp without a UTC suffix before starting an IQ replay", async () => {
  const start = vi.fn<() => Promise<void>>();
  const ui = render(
    <ReplayFilesProvider>
      <DmrReplay
        settings={defaults}
        active={false}
        busy={false}
        replay={null}
        onReplay={start}
        onStop={vi.fn<() => Promise<void>>()}
      />
    </ReplayFilesProvider>
  );
  fireEvent.change(ui.getByLabelText(/Raw IQ start/), {
    target: {value: "2026-01-01T00:00:00"}
  });
  fireEvent.change(ui.getByLabelText("DMR IQ recording"), {
    target: {files: [new File(["iq"], "test.cu8")]}
  });
  fireEvent.click(ui.getByText("Replay DMR IQ", {selector: "button"}));
  expect(await ui.findByText(/timestamp ending in Z/)).toBeTruthy();
  expect(start).not.toHaveBeenCalled();
});

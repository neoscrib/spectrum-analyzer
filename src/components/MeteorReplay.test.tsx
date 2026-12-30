// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, renderHook, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";
import {useMeteorReplay} from "./useMeteorReplay";
import {MeteorReplay} from "./MeteorReplay";

it("prevents replay until an IQ recording is supplied", () => {
  const setError = vi.fn<() => void>();
  const onReplay = vi.fn<() => Promise<void>>();
  const {result} = renderHook(() =>
    useMeteorReplay({
      settings: defaults,
      setDraft: vi.fn<() => void>(),
      draft: defaults.meteor,
      setError,
      onReplay
    })
  );
  const view = () => (
    <ReplayFilesProvider>
      <MeteorReplay
        controls={result.current}
        settings={defaults}
        replay={null}
        busy={false}
        source="idle"
        setError={setError}
        setDraft={vi.fn<() => void>()}
      />
    </ReplayFilesProvider>
  );
  const ui = render(view());
  expect(ui.getByText("Replay Meteor IQ")).toHaveProperty("disabled", true);
  fireEvent.change(ui.getByLabelText("Meteor IQ recording"), {
    target: {files: [new File(["iq"], "signal.cu8")]}
  });
  ui.rerender(view());
  expect(ui.getByText("Replay Meteor IQ")).toHaveProperty("disabled", false);
});

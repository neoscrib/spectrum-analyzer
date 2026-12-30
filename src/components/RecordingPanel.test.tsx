import type {Schedule} from "../recording/schedules";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {idleRecording} from "../recording/model";
import {RecordingPanel} from "./RecordingPanel";

it("records decoded WFM audio as WAV by default", () => {
  const onStart = vi.fn<() => Promise<void>>();
  const ui = render(
    <RecordingPanel
      target={{settings: defaults, monitor: null, generated: false}}
      onScheduled={vi.fn<(s: Schedule) => Promise<string>>()}
      state={idleRecording}
      active
      busy={false}
      preparing={false}
      onStart={onStart}
      onStop={vi.fn<() => Promise<void>>()}
      onLibrary={vi.fn<() => void>()}
      onClear={vi.fn<() => void>()}
    />
  );
  fireEvent.click(ui.getByText("Record audio"));
  expect(onStart).toHaveBeenCalledWith(
    expect.objectContaining({kind: "wav", seconds: 10})
  );
});

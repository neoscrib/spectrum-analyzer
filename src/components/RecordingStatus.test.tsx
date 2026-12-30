// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {idleRecording} from "../recording/model";
import {RecordingStatus} from "./RecordingStatus";

it("announces a failed write and allows dismissal", () => {
  const clear = vi.fn<() => void>();
  const ui = render(
    <RecordingStatus
      preparing={false}
      state={{...idleRecording, phase: "error", reason: "Storage full"}}
      active
      savedKind="iq"
      savedRate={4800000}
      sampleRate={2400000}
      format="cu8"
      result
      onClear={clear}
    />
  );
  expect(ui.getByRole("alert").textContent).toContain("Storage full");
  fireEvent.click(ui.getByRole("button"));
  expect(clear).toHaveBeenCalledOnce();
});

// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {RecordingDestination} from "./RecordingDestination";

it("estimates receiver-specific sizes and disables unavailable streaming", () => {
  const setSeconds = vi.fn<() => void>();
  const ui = render(
    <RecordingDestination
      mode="download"
      setMode={vi.fn<() => void>()}
      byteRate={4800000}
      folderAvailable={false}
      seconds={10}
      setSeconds={setSeconds}
      locked={false}
      folder={undefined}
      setFolder={vi.fn<() => void>()}
    />
  );
  expect(ui.getByText(/10 seconds · 48.0 MB/)).toBeTruthy();
  expect(ui.getByText(/Folder · stream/)).toHaveProperty("disabled", true);
  fireEvent.change(ui.getByLabelText("Recording duration"), {
    target: {value: "0"}
  });
  expect(setSeconds).toHaveBeenCalledWith(0);
});

// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {TranscriptRows} from "./TranscriptRows";

it("pauses following only when a user scrolls away from the bottom", () => {
  const follow = vi.fn<() => void>();
  const ui = render(
    <TranscriptRows
      scroll={{current: null}}
      lastScrollGesture={{current: -3000}}
      setFollow={follow}
      rows={[]}
    />
  );
  const log = ui.getByLabelText("Transcript history");
  Object.defineProperty(log, "scrollHeight", {value: 500});
  fireEvent.scroll(log);
  expect(follow).not.toHaveBeenCalled();
  fireEvent.wheel(log);
  fireEvent.scroll(log);
  expect(follow).toHaveBeenCalledWith(false);
});

// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, act} from "@testing-library/react";
import {now, tle} from "../meteor/tracking.fixture";
import {parseTle} from "../meteor/tracking";
import {DEFAULT_SETTINGS} from "../meteor/settings";
import {MeteorPassList} from "./MeteorPassList";

it("moves the countdown from start to end to finished at the predicted times", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(now);
    const pass = {
      start: now + 1000,
      end: now + 3000,
      peak: now + 2000,
      maximum: 65,
      path: []
    };
    const ui = render(
      <MeteorPassList
        prediction={{
          passes: [pass],
          orbit: parseTle(tle),
          satellite: "METEOR-M2-4",
          observer: DEFAULT_SETTINGS
        }}
      />
    );
    expect(ui.getByText(/Starts in/)).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(ui.getByText(/Ends in/)).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(ui.getByText(/Pass ended/)).toBeTruthy();
    ui.unmount();
  } finally {
    vi.useRealTimers();
  }
});

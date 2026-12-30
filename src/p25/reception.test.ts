// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {renderHook, act} from "@testing-library/react";
import {lockedControl} from "../test/trunk";
import {useP25Reception} from "./reception";

it("expires a stalled receiver and restores it on fresh control telemetry", () => {
  vi.useFakeTimers();
  try {
    const ui = renderHook((status) => useP25Reception(true, status), {
      initialProps: lockedControl()
    });
    expect(ui.result.current).toBe(true);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(ui.result.current).toBe(false);
    ui.rerender(lockedControl(8));
    expect(ui.result.current).toBe(true);
    ui.unmount();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

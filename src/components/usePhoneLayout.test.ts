// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {renderHook, act} from "@testing-library/react";

// Load "./usePhoneLayout" after installing the media query listener.

it("updates at the phone media breakpoint and releases the observer on unmount", async () => {
  const listeners = new Set<() => void>();
  let matches = false;
  const query = vi.fn<(q: string) => unknown>(() => ({
    get matches() {
      return matches;
    },
    addEventListener: (_: string, f: () => void) => listeners.add(f),
    removeEventListener: (_: string, f: () => void) => listeners.delete(f)
  }));
  vi.stubGlobal("matchMedia", query);
  try {
    const {usePhoneLayout} = await import("./usePhoneLayout");
    const ui = renderHook(usePhoneLayout);
    expect(query).toHaveBeenCalledWith("(max-width: 580px)");
    act(() => {
      matches = true;
      listeners.forEach((f) => f());
    });
    expect(ui.result.current).toBe(true);
    ui.unmount();
    expect(listeners.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});

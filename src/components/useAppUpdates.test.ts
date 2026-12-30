// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {renderHook} from "@testing-library/react";

import {useAppUpdates} from "./useAppUpdates";

it("disables installation management on unsupported origins", () => {
  vi.stubGlobal("matchMedia", () => ({matches: false}));
  try {
    const ui = renderHook(() => useAppUpdates({canUpdate: false}));
    expect(ui.result.current.status).toBe("unsupported");
    expect(ui.result.current.updating).toBe(false);
    ui.unmount();
  } finally {
    vi.unstubAllGlobals();
  }
});

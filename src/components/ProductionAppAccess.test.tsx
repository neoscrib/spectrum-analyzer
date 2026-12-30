// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";

import {ProductionAppAccess} from "./ProductionAppAccess";

it("explains unavailable offline access when service workers are absent", () => {
  vi.stubGlobal("matchMedia", () => ({matches: false}));
  try {
    const ui = render(<ProductionAppAccess canUpdate={false} />);
    expect(ui.getByText("Offline access unavailable")).toBeTruthy();
    ui.unmount();
  } finally {
    vi.unstubAllGlobals();
  }
});

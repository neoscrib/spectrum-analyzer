import {afterEach, vi} from "vitest";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  }
);
afterEach(() => vi.unstubAllGlobals());

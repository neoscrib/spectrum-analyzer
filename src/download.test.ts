// @vitest-environment jsdom
import {expect, it, vi, afterEach} from "vitest";
import {downloadBlob, downloadText} from "./download";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("preserves the filename and media type while the browser starts the download", async () => {
  vi.useFakeTimers();
  const createObjectURL = vi
    .fn<(blob: Blob) => string>()
    .mockReturnValue("blob:test");
  const revokeObjectURL = vi.fn<(url: string) => void>();
  vi.stubGlobal("URL", {createObjectURL, revokeObjectURL});
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("export.txt");
      expect(this.getAttribute("href")).toBe("blob:test");
    });
  downloadText("export.txt", "signal", "text/plain");
  expect(click).toHaveBeenCalledOnce();
  const blob = createObjectURL.mock.calls.at(0)?.[0];
  expect(blob?.type).toBe("text/plain");
  expect(await blob?.text()).toBe("signal");
  expect(revokeObjectURL).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:test");
});

it("also releases the URL if the browser refuses the click", () => {
  vi.useFakeTimers();
  const revokeObjectURL = vi.fn<(url: string) => void>();
  vi.stubGlobal("URL", {
    createObjectURL: () => "blob:blocked",
    revokeObjectURL
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {
    throw Error("blocked");
  });
  expect(() => downloadBlob("a.png", new Blob(), 10000)).toThrow("blocked");
  vi.runAllTimers();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:blocked");
});

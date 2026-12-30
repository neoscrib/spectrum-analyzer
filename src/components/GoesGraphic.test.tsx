// @vitest-environment jsdom
import {expect, it, vi, afterEach} from "vitest";
import {render} from "@testing-library/react";
import {GoesGraphic} from "./GoesGraphic";
import type {GoesFile} from "../goes/model";

afterEach(() => vi.unstubAllGlobals());

it("releases the previous preview on replacement and the final one on unmount", () => {
  const file: GoesFile = {
    name: "weather.gif",
    product: 0,
    vc: 3,
    seconds: 0,
    data: Uint8Array.of(71, 73, 70, 56),
    kind: "Graphic"
  };
  const revoke = vi.fn<typeof URL.revokeObjectURL>();
  vi.stubGlobal("URL", {
    createObjectURL: vi
      .fn<typeof URL.createObjectURL>()
      .mockReturnValueOnce("blob:first")
      .mockReturnValueOnce("blob:second"),
    revokeObjectURL: revoke
  });
  const ui = render(<GoesGraphic file={file} />);
  expect(ui.getByAltText(file.name).getAttribute("src")).toBe("blob:first");
  ui.rerender(<GoesGraphic file={{...file, name: "next.gif"}} />);
  expect(revoke).toHaveBeenCalledWith("blob:first");
  expect(ui.getByAltText("next.gif").getAttribute("src")).toBe("blob:second");
  ui.unmount();
  expect(revoke).toHaveBeenLastCalledWith("blob:second");
});

// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {starterLibrary} from "../presets/model";
import {PresetHeading} from "./PresetHeading";

it("rejects oversized imports before interrupting monitoring", () => {
  const stop = vi.fn<() => Promise<void>>();
  const error = vi.fn<() => void>();
  const ui = render(
    <PresetHeading
      library={starterLibrary()}
      scan
      stop={stop}
      setLibrary={vi.fn<() => void>()}
      setBankId={vi.fn<() => void>()}
      setNotice={vi.fn<() => void>()}
      setError={error}
    />
  );
  const input = ui.getByLabelText("Import preset banks");
  fireEvent.change(input, {
    target: {files: [new File([new Uint8Array(1048577)], "banks.json")]}
  });
  expect(error).toHaveBeenCalledWith(
    expect.stringContaining("smaller than 1 MB")
  );
  expect(stop).not.toHaveBeenCalled();
});

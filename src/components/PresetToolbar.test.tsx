// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {starterLibrary} from "../presets/model";
import {required} from "../required";
import {PresetToolbar} from "./PresetToolbar";

const library = starterLibrary();
const bank = required(library.banks[0]);
it("prevents starting a scan without a capture window", () => {
  const ui = render(
    <PresetToolbar
      library={library}
      bank={bank}
      scan={false}
      pending={false}
      busy={false}
      setBankId={vi.fn<() => void>()}
      setQuery={vi.fn<() => void>()}
      setEditor={vi.fn<() => void>()}
      query=""
      add={vi.fn<() => void>()}
      stop={vi.fn<() => Promise<void>>()}
      status={null}
      applied={null}
      onHold={vi.fn<(id: string | null) => void>()}
      windows={[]}
      windowIndex={0}
      switchWindow={vi.fn<(index: number) => Promise<void>>()}
    />
  );
  expect(ui.getByText("Monitor / scan bank")).toHaveProperty("disabled", true);
});

// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {starterLibrary} from "../presets/model";
import {required} from "../required";
import {decoders} from "../decoders";
import {PresetEditor} from "./PresetEditor";

const library = starterLibrary();
const bank = required(library.banks[0]);
it("resets the channel filter on modulation change without losing frequency", () => {
  const editor = required(bank.presets[0]);
  const setEditor = vi.fn<() => void>();
  const ui = render(
    <PresetEditor
      bank={bank}
      editor={editor}
      setEditor={setEditor}
      editFrequency="462.5625"
      setEditFrequency={vi.fn<() => void>()}
      save={vi.fn<() => void>()}
    />
  );
  fireEvent.change(ui.getByLabelText("Preset modulation"), {
    target: {value: "wfm"}
  });
  expect(setEditor).toHaveBeenCalledWith({
    ...editor,
    decoder: "wfm",
    bandwidth: required(decoders.find((d) => d.id === "wfm")).requirements
      .bandwidthHz
  });
});

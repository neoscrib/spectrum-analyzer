// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {starterLibrary, type FrequencyPreset} from "../presets/model";
import {required} from "../required";
import {PresetTable} from "./PresetTable";

const library = starterLibrary();
const bank = required(library.banks[0]);
it("matches a frequency in MHz and tunes the entire saved preset", () => {
  const onTune = vi.fn<() => Promise<boolean>>();
  const ui = render(
    <PresetTable
      bank={bank}
      query="462.5625"
      scan={false}
      status={null}
      applied={null}
      settings={defaults}
      pending={false}
      busy={false}
      updateBank={vi.fn<(presets: FrequencyPreset[]) => void>()}
      setError={vi.fn<() => void>()}
      setScan={vi.fn<() => void>()}
      onTune={onTune}
      edit={vi.fn<(preset: FrequencyPreset) => void>()}
    />
  );
  expect(ui.queryByLabelText("Tune Channel 2")).toBeNull();
  fireEvent.click(ui.getByLabelText("Tune Channel 1"));
  expect(onTune).toHaveBeenCalledWith(bank.presets[0]);
});

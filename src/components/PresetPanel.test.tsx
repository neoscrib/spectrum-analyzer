import type {FrequencyPreset, NfmMonitorConfig} from "../presets/model";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";

import {PresetPanel} from "./PresetPanel";

it("labels generated activity and narrows channels through the shared search control", () => {
  const ui = render(
    <PresetPanel
      settings={{...defaults, decoder: "nfm"}}
      source="test"
      busy={false}
      feed={{events: [], status: null}}
      generation={1}
      applied={null}
      onTune={vi.fn<(preset: FrequencyPreset) => Promise<boolean>>()}
      onMonitor={vi.fn<
        (config: NfmMonitorConfig, center: number) => Promise<boolean>
      >()}
      onStopMonitor={vi.fn<() => Promise<boolean>>()}
      onHold={vi.fn<(id: string | null) => void>()}
    />
  );
  expect(ui.getByText(/TEST SOURCE/)).toBeTruthy();
  fireEvent.change(ui.getByLabelText("Search frequency presets"), {
    target: {value: "Channel 22"}
  });
  expect(ui.getByLabelText("Tune Channel 22")).toBeTruthy();
  expect(ui.queryByLabelText("Tune Channel 1")).toBeNull();
});

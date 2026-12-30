import type {P25Config} from "../p25/model";
// @vitest-environment jsdom
import {expect, it, vi, afterEach} from "vitest";
import {render} from "@testing-library/react";
import {newSite} from "../p25/profiles";
import {DEFAULT_P25_MIX, type P25Mix} from "../p25/audio";
import {lockedControl} from "../test/trunk";
import {grant} from "../p25/p25.fixture";
import {P25PanelContents} from "./P25PanelContents";

const control = 851125000;
const config = newSite(control);
afterEach(() => {
  vi.restoreAllMocks();
});
it("places recent calls directly after ongoing traffic and labels test data", () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({configured: false})
  );
  const ui = render(
    <P25PanelContents
      mix={DEFAULT_P25_MIX}
      onMix={vi.fn<(mix: P25Mix) => void>()}
      config={config}
      onChange={vi.fn<() => void>()}
      feed={{status: lockedControl(), events: [grant]}}
      generation={1}
      test
      active
      playing
      control={control}
      sites={[]}
      legacy={false}
      onTune={vi.fn<(hz: number, site?: P25Config) => Promise<boolean>>()}
    />
  );
  expect(ui.getByText("Control locked")).toBeTruthy();
  expect(ui.getByLabelText("Now Playing").nextElementSibling).toBe(
    ui.getByLabelText("Recent calls")
  );
  expect(ui.getByText(/GENERATED P25 IQ/)).toBeTruthy();
});

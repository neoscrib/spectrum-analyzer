import type {P25Config} from "../p25/model";
// @vitest-environment jsdom
import {expect, it, vi, afterEach} from "vitest";
import {render, fireEvent, within} from "@testing-library/react";
import {newSite} from "../p25/profiles";
import {DEFAULT_P25_MIX, type P25Mix} from "../p25/audio";
import {lockedControl} from "../test/trunk";
import {grant} from "../p25/p25.fixture";
import "../test/dialog";
import {P25Panel} from "./P25Panel";

const control = 851125000;
const config = newSite(control);
afterEach(() => {
  vi.restoreAllMocks();
});
it("opens the station alias editor from a call source in the assembled panel", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({configured: false})
  );
  config.radioAliases = [{id: grant.source, name: "Unit 3", group: ""}];
  const ui = render(
    <P25Panel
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
  const source = await within(
    ui.getByLabelText("Recent calls")
  ).findByLabelText("Edit alias for radio 600075");
  expect(source.textContent).toContain("Unit 3");
  fireEvent.click(source);
  expect(ui.getByLabelText("Radio alias")).toHaveProperty("value", "Unit 3");
});

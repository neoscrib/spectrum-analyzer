import type {P25Config} from "../p25/model";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {newSite} from "../p25/profiles";
import {P25SiteControls} from "./P25SiteControls";

const control = 851125000;
const config = newSite(control);
it("selects the primary frequency of a saved site without treating it as a preset", () => {
  const tune = vi.fn<() => Promise<boolean>>();
  const ui = render(
    <P25SiteControls
      sites={[newSite(852225000)]}
      config={config}
      control={control}
      onTune={tune}
      onSave={vi.fn<(site: P25Config) => void>()}
    />
  );
  fireEvent.change(ui.getByLabelText("Control profile"), {
    target: {value: "852225000"}
  });
  expect(tune).toHaveBeenCalledWith(852225000);
});

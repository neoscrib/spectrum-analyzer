// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {defaults} from "../model";
import {batch} from "../gps/model.fixture";
import {GpsExport} from "./GpsExport";

it("prevents exporting observations before reception", () => {
  const view = (present: boolean) => (
    <GpsExport
      batch={present ? batch : null}
      name="GPS L1 C/A"
      settings={defaults}
    />
  );
  const ui = render(view(false));
  expect(ui.getByRole("button")).toHaveProperty("disabled", true);
  ui.rerender(view(true));
  expect(ui.getByRole("button")).toHaveProperty("disabled", false);
});

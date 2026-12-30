// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {defaults} from "../model";
import {sourceDefaults} from "../sources/model";
import {SearchSetup} from "./SearchSetup";

it("requires a live receiver before starting background measurement", () => {
  const ui = render(
    <SearchSetup
      settings={defaults}
      receiver={sourceDefaults("rtl")}
      ranges={[{low: "420", high: "440"}]}
      setRanges={vi.fn<() => void>()}
      gain={20}
      setGain={vi.fn<() => void>()}
      estimate=""
      live={false}
      disabled={false}
      ending={false}
      begin={vi.fn<() => void>()}
    />
  );
  expect(ui.getByRole("button", {name: /Measure background/})).toHaveProperty(
    "disabled",
    true
  );
  expect(ui.getByLabelText("Remove range 1")).toHaveProperty("disabled", true);
});

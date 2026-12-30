// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {initialSearch} from "../find-frequency/workflow";
import {SearchStages} from "./SearchStages";

it("maps a shortlist to the confirmation step and resets after cancel", () => {
  const view = (stage: "shortlist" | "canceled") => (
    <SearchStages state={{...initialSearch, stage}} />
  );
  const ui = render(view("shortlist"));
  expect(ui.getByRole("listitem", {current: "step"}).textContent).toContain(
    "Confirm"
  );
  ui.rerender(view("canceled"));
  expect(ui.getByRole("listitem", {current: "step"}).textContent).toContain(
    "Set up"
  );
});

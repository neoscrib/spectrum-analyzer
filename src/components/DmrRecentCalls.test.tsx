// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {voice, batch} from "../dmr/model.fixture";
import {DmrRecentCalls} from "./DmrRecentCalls";

it("uses UTC for referenced captures and session seconds for unreferenced calls", () => {
  const view = (referenced: boolean) => (
    <DmrRecentCalls
      calls={[{...voice, last: 5}]}
      batch={referenced ? batch : null}
      nameOf={String}
      following={false}
      names={{42: "Transit"}}
    />
  );
  const ui = render(view(true));
  expect(ui.getByText("00:00:02Z")).toBeTruthy();
  expect(ui.getByText("Transit")).toBeTruthy();
  ui.rerender(view(false));
  expect(ui.getByText("2.0 s")).toBeTruthy();
});

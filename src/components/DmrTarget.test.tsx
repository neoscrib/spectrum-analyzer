// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {voice} from "../dmr/model.fixture";
import {DmrTarget} from "./DmrTarget";

it("distinguishes the same numeric address in group and individual calls", () => {
  const ui = render(<DmrTarget call={voice} />);
  expect(ui.getByText("TG 42")).toBeTruthy();
  ui.rerender(<DmrTarget call={{...voice, Group: false}} />);
  expect(ui.queryByText("TG 42")).toBeNull();
  expect(ui.getByText("42")).toBeTruthy();
});

// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {voice} from "../dmr/model.fixture";
import {DmrCaller} from "./DmrCaller";

it("preserves the numeric radio ID alongside the received talker alias", () => {
  const ui = render(<DmrCaller call={voice} />);
  expect(ui.getByText("25")).toBeTruthy();
  expect(ui.getByText("Unit A")).toBeTruthy();
});

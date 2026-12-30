// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {capture, pwm} from "../ook/model.fixture";
import {OokBurstViewer} from "./OokBurstViewer";

it("links keyboard focus on a binary digit to the captured pulse and hex byte", () => {
  const ui = render(
    <OokBurstViewer
      capture={capture}
      options={pwm}
      showBytes
      onShowBytes={vi.fn<(show: boolean) => void>()}
    />
  );
  fireEvent.focus(ui.getByLabelText("Bit 2 = 0"));
  expect(ui.getByLabelText(/Hex A6/).getAttribute("data-highlighted")).toBe(
    "true"
  );
  expect(
    ui.container
      .querySelector(".ook-symbol.is-highlighted")
      ?.getAttribute("data-start-us")
  ).toBe("1500");
});

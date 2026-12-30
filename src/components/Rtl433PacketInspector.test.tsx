// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {message} from "../rtl433/message.fixture";
import {Rtl433PacketInspector} from "./Rtl433PacketInspector";

it("distinguishes padding bits from source truncation", () => {
  const ui = render(<Rtl433PacketInspector message={message} />);
  expect(ui.getByText(/Raw capture is truncated/)).toBeTruthy();
  expect(ui.getByTitle(/2 captured bits.*padding/)).toBeTruthy();
  expect(ui.getByText(/10 bits.*16 source bits/)).toBeTruthy();
});

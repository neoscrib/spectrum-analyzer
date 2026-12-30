// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {message} from "../rtl433/message.fixture";
import {Rtl433Message} from "./Rtl433Message";

it("distinguishes a zero device ID from an absent ID and labels synthetic data", () => {
  const ui = render(<Rtl433Message message={message} defaultOpen={false} />);
  expect(ui.getByText("ID 0")).toBeTruthy();
  expect(ui.getByText(/433.9200 MHz · GENERATED TEST/)).toBeTruthy();
  expect(ui.queryByText(/Decoded message/)).toBeNull();
});

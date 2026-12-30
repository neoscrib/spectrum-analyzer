// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {message} from "../rtl433/message.fixture";
import {rtl433Defaults, type Rtl433Options} from "../rtl433/model";
import {Rtl433Panel} from "./Rtl433Panel";

it("filters on decoded fields without changing retained message count", () => {
  const ui = render(
    <Rtl433Panel
      status={null}
      protocols={[]}
      messages={[message]}
      options={rtl433Defaults}
      active
      test
      busy={false}
      onApply={vi.fn<(options: Rtl433Options) => void>()}
      onClear={vi.fn<() => void>()}
    />
  );
  const input = ui.getByLabelText("Search rtl_433 messages");
  fireEvent.change(input, {target: {value: "other"}});
  expect(ui.getByText(/0 shown · last 1/)).toBeTruthy();
  fireEvent.change(input, {target: {value: "nExUs"}});
  expect(ui.getByText(/1 shown · last 1/)).toBeTruthy();
});

// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {o} from "../dmr/model.fixture";
import {DmrEntity} from "./DmrEntity";

it("trims a saved fleet label without overwriting another radio", () => {
  const save = vi.fn<() => void>();
  const ui = render(
    <DmrEntity chosen={o} labels={{"54": "North"}} saveLabels={save} />
  );
  fireEvent.change(ui.getByPlaceholderText("Local label for this radio"), {
    target: {value: "  South "}
  });
  fireEvent.click(ui.getByText("Save label"));
  expect(save).toHaveBeenCalledWith({"54": "North", [o.id]: "South"});
});

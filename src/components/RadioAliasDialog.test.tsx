// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import "../test/dialog";
import {RadioAliasDialog} from "./RadioAliasDialog";

it("focuses the alias input and normalizes the saved radio name", () => {
  const save = vi.fn<() => void>();
  const ui = render(
    <RadioAliasDialog
      id={123}
      aliases={[]}
      fleet={false}
      onChange={save}
      onClose={() => {}}
    />
  );
  const input = ui.getByLabelText("Radio alias");
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, {target: {value: "  Engine 1  "}});
  fireEvent.click(ui.getByRole("button", {name: /Save/}));
  expect(save).toHaveBeenCalledWith([
    expect.objectContaining({id: 123, name: "Engine 1"})
  ]);
});

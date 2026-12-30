// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import "fake-indexeddb/auto";
import {NoteField} from "./NoteField";

it("preserves the previous notebook path when the user re-enables note creation", () => {
  const change = vi.fn<(folder?: string) => void>();
  const ui = render(<NoteField folder="Weather/Local" change={change} />);
  fireEvent.click(ui.getByLabelText("Create notebook entry"));
  expect(change).toHaveBeenCalledWith(undefined);
  ui.rerender(<NoteField change={change} />);
  fireEvent.click(ui.getByLabelText("Create notebook entry"));
  expect(change).toHaveBeenLastCalledWith("Weather/Local");
});

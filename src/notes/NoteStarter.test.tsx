// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {NoteStarter} from "./NoteStarter";

it("prepares a new note with the current tuning", () => {
  const edit = vi.fn<() => void>();
  const ui = render(
    <NoteStarter saving={false} edit={edit} tuning="25 MHz WWV" />
  );
  fireEvent.click(ui.getByRole("button", {name: /25 MHz WWV/}));
  expect(edit).toHaveBeenCalledWith(undefined, true);
});

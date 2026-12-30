// @vitest-environment jsdom
import {it, expect, vi} from "vitest";
import {fireEvent} from "@testing-library/react";
import {openNotes} from "../test/notebook";

it("dismisses the notebook from its named close control", async () => {
  const close = vi.fn<() => void>();
  const ui = await openNotes(undefined, close);
  fireEvent.click(ui.getByLabelText("Close notes"));
  expect(close).toHaveBeenCalledOnce();
});

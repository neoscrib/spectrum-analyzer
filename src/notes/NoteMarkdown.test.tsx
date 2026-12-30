// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";

import {NoteMarkdown} from "./NoteMarkdown";

it("turns a frequency into a tuning action without linking inline code", () => {
  const onTune = vi.fn<() => void>();
  const ui = render(
    <NoteMarkdown
      body={
        "162.425 MHz NFM and " +
        String.fromCharCode(96) +
        "162.400 MHz" +
        String.fromCharCode(96)
      }
      decoder="wfm"
      disabled={false}
      onTune={onTune}
      assets={new Map()}
      onBrowse={() => {}}
    />
  );
  const buttons = ui.getAllByRole("button");
  expect(buttons).toHaveLength(1);
  fireEvent.click(buttons[0]!);
  expect(onTune).toHaveBeenCalledWith({hz: 162425000, decoder: "nfm"});
});

import "fake-indexeddb/auto";
import "./dialog";
import {
  cleanup,
  render,
  waitFor,
  type RenderResult
} from "@testing-library/react";
import {afterEach} from "vitest";
import {defaults} from "../model";
import {sourceDefaults} from "../sources/model";
import {OperatorNotes} from "../notes/OperatorNotes";
import {Library} from "../library/Library";
import {
  openNotebook,
  type Asset,
  type NoteTarget,
  type Note
} from "../library/db";
import {writeNote} from "../notes/store";

afterEach(cleanup);

export const openNotes = async (
  target?: NoteTarget,
  onDismiss = () => {}
): Promise<RenderResult> => {
  const ui = render(
    <OperatorNotes
      open
      target={target}
      onBrowse={() => {}}
      onDismiss={onDismiss}
      settings={defaults}
      receiver={sourceDefaults("rtl")}
      onTune={async () => true}
      receiverError=""
    />
  );
  await waitFor(() => {
    if (ui.getByRole("button", {name: "New note"}).hasAttribute("disabled")) {
      throw Error("Notes still loading");
    }
  });
  return ui;
};
export const savedNote = (
  title: string,
  body: string,
  folder = ""
): Promise<Note> =>
  writeNote({id: crypto.randomUUID(), title, body, folder, updated: 0});
export const asset: Asset = {
  id: crypto.randomUUID(),
  name: "pass.png",
  type: "image/png",
  size: 64,
  created: 1000
};
export const openLibrary = async (
  focusId?: string,
  onAttach?: (item: Asset) => void
): Promise<RenderResult> => {
  const db = await openNotebook();
  try {
    await db.put("assets", asset);
  } finally {
    db.close();
  }
  const ui = render(
    <Library
      {...(focusId ? {focusId} : {})}
      onClose={() => {}}
      {...(onAttach ? {onAttach} : {})}
    />
  );
  await waitFor(() => {
    if (ui.getByLabelText("Close library").hasAttribute("disabled")) {
      throw Error("Library still loading");
    }
  });
  return ui;
};

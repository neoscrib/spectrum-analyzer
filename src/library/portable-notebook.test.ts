import {it, expect} from "vitest";
import {folderPath, moveTree, ancestors} from "../notes/folders";
import {parseNotebook, exportBackup} from "../notes/backup";
import {notebookDownload, readBackup} from "../notes/bundle";
import {image, note} from "./library.fixture";

it("keeps folder ancestors, empty folders, relative file IDs and old JSON", async () => {
  const n = {...note, attachments: [image.id]};
  const {blob, extension} = await notebookDownload(
    [n],
    ["Empty"],
    [image],
    false
  );
  expect(extension).toBe("json");
  const loaded = await readBackup(blob);
  expect(loaded.notes).toEqual([n]);
  expect(loaded.folders).toEqual(["Empty", "Meteor-M", "Meteor-M/December"]);
  expect(() =>
    parseNotebook(exportBackup([{...note, attachments: ["../bad"]}]))
  ).toThrow(/Invalid note/i);
  expect(
    parseNotebook(
      JSON.stringify({
        format: "spectrum-operator-notes",
        version: 1,
        notes: []
      })
    )
  ).toEqual({notes: [], folders: []});
});

it("moves only descendants and rejects cycles, invalid and duplicate paths", () => {
  const dirs = ["A", "A/B", "A/B/C", "AB", "X"];
  expect(moveTree(dirs, "A", "X/Q")).toEqual([
    ["A", "X/Q"],
    ["A/B", "X/Q/B"],
    ["A/B/C", "X/Q/B/C"]
  ]);
  expect(() => moveTree(dirs, "A", "A/B/D")).toThrow(/new path/i);
  expect(() => moveTree(dirs, "A", "X")).toThrow(/new path/i);
  expect(ancestors(folderPath(" A/ B /C "))).toEqual(["A", "A/B", "A/B/C"]);
  for (const path of [" ", "a//b", "A/..", "/A"]) {
    expect(() => folderPath(path)).toThrow(/folder name/i);
  }
});

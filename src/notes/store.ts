import {openNotebook as open, type Note, type Asset} from "../library/db";
import {planImport} from "./backup";
import {readBackup} from "./bundle";
import {stageFile} from "../library/storage";

import {ancestors, folderPath, moveTree, within} from "./folders";

export type {Note} from "../library/db";

const newestFirst = (a: Note, b: Note) => b.updated - a.updated;

export const readNotebook = async (): Promise<{
  notes: Note[];
  folders: string[];
  assets: Asset[];
}> => {
  const db = await open();
  try {
    const tx = db.transaction(["notes", "folders", "assets"]);
    const [notes, folders, assets] = await Promise.all([
      tx.objectStore("notes").getAll(),
      tx.objectStore("folders").getAll(),
      tx.objectStore("assets").getAll()
    ]);
    return {notes: notes.sort(newestFirst), folders, assets};
  } finally {
    db.close();
  }
};

export const importBackup = async (
  file: File
): Promise<{
  restored: number;
  added: number;
  copies: number;
  skipped: number;
}> => {
  // Validate everything before opening the database. Read and add in one
  // transaction so concurrent tabs and quota errors cannot cause a partial merge.
  const {notes: incoming, folders, files} = await readBackup(file);
  const staged: {item: Asset; discard: () => Promise<void>}[] = [];
  const db = await open();
  try {
    for (const {item, data} of files) {
      const saved = await db.get("assets", item.id);
      if (saved) {
        if (
          item.size !== saved.size ||
          item.name !== saved.name ||
          item.type !== saved.type
        ) {
          throw Error("Conflicting file identity in backup.");
        }
        continue;
      }
      const {key, discard} = await stageFile(data);
      staged.push({item: {...item, blobKey: key}, discard});
    }
    const tx = db.transaction(["notes", "folders", "assets"], "readwrite");
    const current = await tx.objectStore("notes").getAll();
    const {additions, copies, skipped} = planImport(current, incoming);
    await Promise.all([
      ...additions.map((n) => tx.objectStore("notes").add(n)),
      ...folders.map((f) => tx.objectStore("folders").put(f, f)),
      ...staged.map(({item}) => tx.objectStore("assets").add(item)),
      tx.done
    ]);
    return {
      restored: staged.length,
      added: additions.length,
      copies,
      skipped
    };
  } catch (e) {
    await Promise.all(staged.map(({discard}) => discard()));
    throw e;
  } finally {
    db.close();
  }
};

// Check and write in one transaction so editing an old tab cannot overwrite
// a newer copy, or recreate a note deleted in another tab.
export const writeNote = async (note: Note, remove = false): Promise<Note> => {
  const db = await open();
  try {
    const tx = db.transaction(["notes", "folders"], "readwrite");
    const store = tx.objectStore("notes");
    const old = await store.get(note.id);
    if ((old?.updated ?? 0) !== note.updated) {
      throw Error(
        "This note changed in another tab. Copy any edits, then reopen the notebook to load the latest version."
      );
    }
    const saved = {
      ...note,
      folder: note.folder ? folderPath(note.folder) : "",
      title: note.title.trim(),
      updated: Math.max(note.updated + 1, Date.now())
    };
    await Promise.all([
      ...(!remove ? ancestors(saved.folder) : []).map((f) =>
        tx.objectStore("folders").put(f, f)
      ),
      remove ? store.delete(note.id) : store.put(saved),
      tx.done
    ]);
    return saved;
  } finally {
    db.close();
  }
};

// Paths make backups portable. A subtree move and every affected note change
// together, invalidating any stale draft open in another tab.
export const changeFolder = async (from: string, to: string): Promise<void> => {
  if (!from && !to) {
    throw Error("Choose a folder name.");
  }
  if (to) {
    to = folderPath(to);
  }
  const db = await open();
  try {
    const tx = db.transaction(["folders", "notes"], "readwrite");
    const dirs = tx.objectStore("folders");
    const notes = tx.objectStore("notes");
    const folders = await dirs.getAll();
    if (!from && folders.includes(to)) {
      throw Error("That folder already exists.");
    }
    const changes = from ? moveTree(folders, from, to) : [];
    const moved = from
      ? (await notes.getAll()).filter((n) => within(n.folder ?? "", from))
      : [];
    if (!to && (changes.length > 1 || moved.length)) {
      throw Error("Only empty folders can be deleted.");
    }
    await Promise.all([
      ...changes.map(([old]) => dirs.delete(old)),
      ...ancestors(to).map((path) => dirs.put(path, path)),
      ...changes
        .filter(([, path]) => !!path)
        .map(([, path]) => dirs.put(path, path)),
      ...moved.map((n) =>
        notes.put({
          ...n,
          folder: to + n.folder!.slice(from.length),
          updated: Math.max(Date.now(), n.updated + 1)
        })
      ),
      tx.done
    ]);
  } finally {
    db.close();
  }
};

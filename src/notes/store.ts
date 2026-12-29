import { openDB, type DBSchema } from "idb";
import type { DecoderId } from "../model";
import { parseBackup, planImport } from "./backup";

export interface Note {
  id: string;
  title: string;
  body: string;
  decoder?: DecoderId;
  updated: number;
}

interface Notebook extends DBSchema {
  notes: { key: string; value: Note };
}

function open() {
  return openDB<Notebook>("spectrum-operator-notes", 1, {
    upgrade(db) {
      db.createObjectStore("notes", { keyPath: "id" });
    },
  });
}

const newestFirst = (a: Note, b: Note) => b.updated - a.updated;

export async function readNotes() {
  const db = await open();
  try {
    const notes = await db.getAll("notes");
    return notes.sort(newestFirst);
  } finally {
    db.close();
  }
}

export async function importBackup(text: string) {
  // Validate everything before opening the database. Read and add in one
  // transaction so concurrent tabs and quota errors cannot cause a partial merge.
  const incoming = parseBackup(text);
  const db = await open();
  try {
    const tx = db.transaction("notes", "readwrite");
    const current = await tx.store.getAll();
    const { additions, copies, skipped } = planImport(current, incoming);
    await Promise.all([...additions.map((n) => tx.store.add(n)), tx.done]);
    return {
      notes: [...current, ...additions].sort(newestFirst),
      added: additions.length,
      copies,
      skipped,
    };
  } finally {
    db.close();
  }
}

// Check and write in one transaction so editing an old tab cannot overwrite
// a newer copy, or recreate a note deleted in another tab.
export async function writeNote(note: Note, remove = false) {
  const db = await open();
  try {
    const tx = db.transaction("notes", "readwrite");
    const old = await tx.store.get(note.id);
    if ((old?.updated ?? 0) !== note.updated)
      throw Error(
        "This note changed in another tab. Copy any edits, then reopen the notebook to load the latest version.",
      );
    const saved = {
      ...note,
      title: note.title.trim(),
      updated: Math.max(note.updated + 1, Date.now()),
    };
    await Promise.all([
      remove ? tx.store.delete(note.id) : tx.store.put(saved),
      tx.done,
    ]);
    return saved;
  } finally {
    db.close();
  }
}

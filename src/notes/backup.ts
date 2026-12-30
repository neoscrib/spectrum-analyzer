import {isList, isRecord} from "../json";
import {decoders} from "../decoders";
import type {Note} from "./store";
import {ancestors, folderPath} from "./folders";
import {assetId} from "../library/links";

const format = "spectrum-operator-notes";

export const exportBackup = (notes: Note[], folders: string[] = []): string => {
  return JSON.stringify({format, version: 1, notes, folders}, null, 2);
};

export const parseBackup = (text: string): Note[] => {
  return parseNotebook(text).notes;
};
export function parseNotebook(text: string): {
  notes: Note[];
  folders: string[];
} {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error("Choose a JSON file created with Export all.");
  }
  if (!isRecord(data) || data.format !== format || !isList(data.notes)) {
    throw Error("This file is not an Operator's Notes backup.");
  }
  if (data.version !== 1) {
    throw Error("Unsupported notebook backup version.");
  }

  const folders = new Set<string>();
  const include = (path: unknown) => {
    if (typeof path !== "string" || folderPath(path) !== path) {
      throw Error("Invalid folder in backup.");
    }
    ancestors(path).forEach((f) => folders.add(f));
  };
  if (data.folders !== undefined) {
    if (!Array.isArray(data.folders)) {
      throw Error("Invalid folders in backup.");
    }
    data.folders.forEach(include);
  }
  const ids = new Set<string>();
  const notes: Note[] = data.notes.map((row: unknown, index: number) => {
    const note = row as Partial<Note> | null;
    if (
      typeof note?.id !== "string" ||
      !note.id.trim() ||
      ids.has(note.id) ||
      typeof note.title !== "string" ||
      !note.title.trim() ||
      typeof note.body !== "string" ||
      typeof note.updated !== "number" ||
      !Number.isSafeInteger(note.updated) ||
      note.updated <= 0 ||
      !Number.isFinite(new Date(note.updated).getTime()) ||
      (note.attachments !== undefined &&
        (!Array.isArray(note.attachments) ||
          note.attachments.some(
            (id) => typeof id !== "string" || !assetId.test(id)
          ) ||
          new Set(note.attachments).size !== note.attachments.length)) ||
      (note.decoder !== undefined &&
        !decoders.some((d) => d.id === note.decoder))
    ) {
      throw Error(
        `Invalid note at position ${index + 1}. No notes were imported.`
      );
    }
    const {id, title, body, decoder, updated, folder, attachments} = note;
    if (folder !== undefined && folder !== "") {
      include(folder);
    }
    ids.add(id);
    return {id, title, body, decoder, updated, folder, attachments};
  });
  return {notes, folders: [...folders]};
}

// Compare saved content, ignoring edits that only changed the timestamp.
const content = (note: Note) =>
  JSON.stringify([
    note.title,
    note.body,
    note.decoder,
    note.folder ?? "",
    note.attachments ?? []
  ]);

export const planImport = (
  current: Note[],
  incoming: Note[]
): {additions: Note[]; copies: number; skipped: number} => {
  const ids = new Set(current.map((n) => n.id));
  const saved = new Set(current.map(content));
  const additions: Note[] = [];
  let copies = 0;
  for (const note of incoming) {
    if (saved.has(content(note))) {
      continue;
    }
    if (ids.has(note.id)) {
      const copy = {...note, title: note.title + " (imported)"};
      if (saved.has(content(copy))) {
        continue;
      }
      additions.push({...copy, id: crypto.randomUUID()});
      copies++;
    } else {
      additions.push(note);
    }
  }
  return {additions, copies, skipped: incoming.length - additions.length};
};

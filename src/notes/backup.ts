import { decoders } from "../decoders";
import type { Note } from "./store";

const format = "spectrum-operator-notes";

export function exportBackup(notes: Note[]) {
  return JSON.stringify({ format, version: 1, notes }, null, 2);
}

export function parseBackup(text: string): Note[] {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error("Choose a JSON file created with Export all.");
  }
  if (data?.format !== format || !Array.isArray(data.notes))
    throw Error("This file is not an Operator's Notes backup.");
  if (data.version !== 1) throw Error("Unsupported notebook backup version.");

  const ids = new Set<string>();
  return data.notes.map((row: unknown, index: number) => {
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
      (note.decoder !== undefined &&
        !decoders.some((d) => d.id === note.decoder))
    ) {
      throw Error(
        `Invalid note at position ${index + 1}. No notes were imported.`,
      );
    }
    const { id, title, body, decoder, updated } = note;
    ids.add(id);
    return { id, title, body, decoder, updated };
  });
}

// Compare saved content, ignoring edits that only changed the timestamp.
const content = (note: Note) =>
  JSON.stringify([note.title, note.body, note.decoder]);

export function planImport(current: Note[], incoming: Note[]) {
  const ids = new Set(current.map((n) => n.id));
  const saved = new Set(current.map(content));
  const additions: Note[] = [];
  let copies = 0;
  for (const note of incoming) {
    if (saved.has(content(note))) continue;
    if (ids.has(note.id)) {
      const copy = { ...note, title: note.title + " (imported)" };
      if (saved.has(content(copy))) continue;
      additions.push({ ...copy, id: crypto.randomUUID() });
      copies++;
    } else {
      additions.push(note);
    }
  }
  return { additions, copies, skipped: incoming.length - additions.length };
}

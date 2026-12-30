import { openDB, type DBSchema } from "idb";
import type { DecoderId } from "../model";
import type { CaptureInfo } from "../recording/model";

export interface Note {
  id: string;
  title: string;
  body: string;
  decoder?: DecoderId;
  updated: number;
  folder?: string;
  attachments?: string[];
}

export interface Asset {
  id: string;
  /** A restored object is staged under a fresh physical key before publication. */
  blobKey?: string;
  name: string;
  type: string;
  size: number;
  created: number;
  description?: string;
  recording?: { info: CaptureInfo; metadata: string };
  audio?: { info: CaptureInfo; seconds: number };
}
export type NoteTarget =
  | { id: string }
  | {
      title: string;
      body: string;
      decoder?: DecoderId;
      attachments: string[];
      folder?: string;
    };

interface Notebook extends DBSchema {
  notes: { key: string; value: Note };
  folders: { key: string; value: string };
  assets: { key: string; value: Asset };
}

export function openNotebook() {
  return openDB<Notebook>("spectrum-operator-notes", 2, {
    upgrade(db, old) {
      if (old < 1) db.createObjectStore("notes", { keyPath: "id" });
      db.createObjectStore("folders");
      db.createObjectStore("assets", { keyPath: "id" });
    },
  });
}

import {type IDBPDatabase, openDB, type DBSchema} from "idb";

import type {DecoderId} from "../model";
import type {CaptureInfo} from "../recording/model";

export interface Note {
  id: string;
  title: string;
  body: string;
  decoder?: DecoderId | undefined;
  updated: number;
  folder?: string | undefined;
  attachments?: string[] | undefined;
}

export interface Asset {
  id: string;
  /** A restored object is staged under a fresh physical key before publication. */
  blobKey?: string;
  name: string;
  type: string;
  size: number;
  created: number;
  description?: string | undefined;
  recording?: {info: CaptureInfo; metadata: string};
  audio?: {info: CaptureInfo; seconds: number};
}
export type NoteTarget =
  | {id: string}
  | {
      title: string;
      body: string;
      decoder?: DecoderId | undefined;
      attachments: string[];
      folder?: string | undefined;
    };

interface Notebook extends DBSchema {
  notes: {key: string; value: Note};
  folders: {key: string; value: string};
  assets: {key: string; value: Asset};
}

export const openNotebook = (): Promise<IDBPDatabase<Notebook>> => {
  return openDB<Notebook>("spectrum-operator-notes", 2, {
    upgrade(db, old) {
      if (old < 1) {
        db.createObjectStore("notes", {keyPath: "id"});
      }
      db.createObjectStore("folders");
      db.createObjectStore("assets", {keyPath: "id"});
    }
  });
};

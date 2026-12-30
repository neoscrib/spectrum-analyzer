import type {TransmissionTranscript, TranscriptionConfig} from "./types";

export interface StoredTranscript {
  id: string;
  savedAt: number;
  bytes: number;
  transcript: TransmissionTranscript;
}
export const retainedTranscripts = (
  rows: StoredTranscript[],
  config: Pick<TranscriptionConfig, "retentionHours" | "storageMb">,
  now = Date.now()
): StoredTranscript[] => {
  let used = 0;
  return rows
    .filter((r) => r.savedAt > now - config.retentionHours * 3600000)
    .sort((a, b) => b.savedAt - a.savedAt)
    .filter((r, i) => {
      used += r.bytes;
      return i < 1000 && used <= config.storageMb * 1024 * 1024;
    });
};
/** Separate from model weights; only text/metadata, never raw audio. */
export class TranscriptHistory {
  private chain: Promise<unknown> = Promise.resolve();
  private async access<T>(
    run: (store: IDBObjectStore) => IDBRequest<T>,
    mode: IDBTransactionMode
  ): Promise<T> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("spectrum-speech-history", 1);
      r.onupgradeneeded = () =>
        r.result.createObjectStore("transcripts", {keyPath: "id"});
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(Error("Transcript storage is unavailable."));
    });
    return new Promise((resolve, reject) => {
      const tx = db.transaction("transcripts", mode);
      const r = run(tx.objectStore("transcripts"));
      tx.oncomplete = () => {
        db.close();
        resolve(r.result);
      };
      tx.onabort = tx.onerror = () => {
        db.close();
        reject(
          Error(
            "Could not save transcript history. Free browser storage or disable persistence."
          )
        );
      };
    });
  }
  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = this.chain.then(task);
    this.chain = next.catch(() => {});
    return next;
  }
  load(config: TranscriptionConfig): Promise<TransmissionTranscript[]> {
    return this.serialize(async () => {
      const all = (await this.access(
        (s) => s.getAll(),
        "readonly"
      )) as StoredTranscript[];
      const kept = retainedTranscripts(all, config);
      const ids = new Set(kept.map((r) => r.id));
      for (const r of all) {
        if (!ids.has(r.id)) {
          await this.access((s) => s.delete(r.id), "readwrite");
        }
      }
      return kept.map((r) => r.transcript);
    });
  }
  save(
    row: TransmissionTranscript,
    config: TranscriptionConfig
  ): Promise<void> {
    return this.serialize(async () => {
      const transcript = structuredClone(row);
      const bytes = new TextEncoder().encode(JSON.stringify(transcript)).length;
      await this.access(
        (s) =>
          s.put({
            id: row.id,
            savedAt: Date.now(),
            bytes,
            transcript
          } satisfies StoredTranscript),
        "readwrite"
      );
      const all = (await this.access(
        (s) => s.getAll(),
        "readonly"
      )) as StoredTranscript[];
      const keep = new Set(retainedTranscripts(all, config).map((r) => r.id));
      for (const r of all) {
        if (!keep.has(r.id)) {
          await this.access((s) => s.delete(r.id), "readwrite");
        }
      }
    });
  }
  clear(): Promise<undefined> {
    return this.serialize(() => this.access((s) => s.clear(), "readwrite"));
  }
}

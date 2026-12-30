import {speechModel, type SpeechModel} from "./models";

export interface CachedModel {
  id: string;
  bytes: number;
  sha256: string;
  savedAt: number;
  blob: Blob;
}
const inFlight = new Map<string, Promise<void>>();
const requireIntegritySupport = () => {
  if (!globalThis.crypto?.subtle) {
    throw Error(
      "Speech model integrity verification requires HTTPS or localhost."
    );
  }
};
const openModels = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("spectrum-speech-models", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("models", {keyPath: "id"});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        Error(
          "Model storage is unavailable. Enable browser storage or free space."
        )
      );
  });
};
const access = async <T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> => {
  const db = await openModels();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("models", mode);
    const request = action(tx.objectStore("models"));
    tx.oncomplete = () => {
      db.close();
      resolve(request.result);
    };
    tx.onabort = tx.onerror = () => {
      db.close();
      reject(Error("Model storage failed. Check available disk space."));
    };
  });
};
export const verifyModel = async (
  bytes: ArrayBuffer,
  model: SpeechModel
): Promise<void> => {
  requireIntegritySupport();
  if (bytes.byteLength !== model.bytes) {
    throw Error("Model size does not match the pinned model manifest.");
  }
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (v) => v.toString(16).padStart(2, "0")
  ).join("");
  // oxlint-disable-next-line security/detect-possible-timing-attacks -- Both the downloaded model and its pinned digest are public.
  if (hash !== model.sha256) {
    throw Error(
      "Model integrity verification failed. Delete it and download again."
    );
  }
};
export class ModelStore {
  async list(): Promise<Omit<CachedModel, "blob">[]> {
    const rows = await access("readonly", (s) => s.getAll());
    return (rows as CachedModel[]).map(({blob: _blob, ...entry}) => entry);
  }
  async remove(id: string): Promise<void> {
    await access("readwrite", (s) => s.delete(id));
  }
  async import(id: string, bytes: ArrayBuffer): Promise<void> {
    const model = speechModel(id);
    await verifyModel(bytes, model);
    await access("readwrite", (s) =>
      s.put({
        id,
        bytes: model.bytes,
        sha256: model.sha256,
        savedAt: Date.now(),
        blob: new Blob([bytes])
      })
    );
  }
  async load(id: string): Promise<ArrayBuffer> {
    const model = speechModel(id);
    const cached = (await access("readonly", (s) => s.get(id))) as
      CachedModel | undefined;
    if (!cached || cached.sha256 !== model.sha256) {
      throw Error(
        "The selected model is not cached. Download it while online."
      );
    }
    const data = await cached.blob.arrayBuffer();
    await verifyModel(data, model);
    return data;
  }
  async ensure(
    id: string,
    progress: (fraction: number) => void,
    signal?: AbortSignal
  ): Promise<void> {
    requireIntegritySupport();
    const model = speechModel(id);
    const entry = (await access("readonly", (s) => s.get(id))) as
      CachedModel | undefined;
    if (entry?.sha256 === model.sha256) {
      progress(1);
      return;
    }
    const pending = inFlight.get(id);
    if (pending) {
      try {
        await pending;
        progress(1);
        return;
      } catch (error) {
        if (
          error instanceof DOMException &&
          error.name === "AbortError" &&
          !signal?.aborted
        ) {
          return this.ensure(id, progress, signal);
        }
        throw error;
      }
    }
    const task = (async () => {
      const estimate = await navigator.storage?.estimate?.();
      if (
        estimate?.quota &&
        estimate.quota - (estimate.usage ?? 0) < model.bytes * 1.1
      ) {
        throw Error(
          "Not enough browser storage for this model. Delete a model or choose a smaller one."
        );
      }
      const response = await fetch(model.url, {
        signal: signal ?? null,
        credentials: "omit",
        cache: "no-store"
      });
      if (!response.ok || !response.body) {
        throw Error(
          `Model download failed (${response.status}). Check your connection or import the verified model file.`
        );
      }
      const bytes = new Uint8Array(model.bytes);
      const reader = response.body.getReader();
      let at = 0;
      let last = 0;
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) {
            break;
          }
          if (at + chunk.value.length > bytes.length) {
            throw Error("Downloaded model is larger than expected.");
          }
          bytes.set(chunk.value, at);
          at += chunk.value.length;
          if (performance.now() - last > 100) {
            progress(at / model.bytes);
            last = performance.now();
          }
        }
      } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
      }
      if (at !== model.bytes) {
        throw Error("Model download was incomplete.");
      }
      if (signal?.aborted) {
        throw new DOMException("Download cancelled", "AbortError");
      }
      await this.import(id, bytes.buffer);
      progress(1);
    })();
    inFlight.set(id, task);
    try {
      await task;
    } finally {
      inFlight.delete(id);
    }
  }
}

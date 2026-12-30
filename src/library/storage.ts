import {openNotebook, type Asset} from "./db";
import {assetId, referencedIds} from "./links";
import type {RecordingSink} from "../recording/model";
import {PCM_BYTES} from "../recording/wav";

export const canStoreFiles = (): boolean =>
  typeof navigator.storage?.getDirectory === "function";
export const storageError = (e: unknown): string => {
  if (e instanceof DOMException && e.name === "QuotaExceededError") {
    return "Browser storage is full. Free space in the library or choose a folder.";
  }
  if (e instanceof Error) {
    return e.message;
  }
  return String(e);
};

const directory = async () => {
  if (!canStoreFiles()) {
    throw Error(
      "This browser cannot store local files here. Use HTTPS or localhost with OPFS support."
    );
  }
  return (await navigator.storage.getDirectory()).getDirectoryHandle(
    "spectrum-blobs",
    {create: true}
  );
};
export const storageSpace = async (): Promise<
  {usage: number; quota: number; available: number} | undefined
> => {
  const estimate = await navigator.storage?.estimate?.();
  if (estimate?.quota === undefined || estimate.usage === undefined) {
    return;
  }
  const {usage, quota} = estimate;
  return {usage, quota, available: Math.max(0, quota - usage)};
};
export const listAssets = async (): Promise<Asset[]> => {
  const db = await openNotebook();
  try {
    return (await db.getAll("assets")).sort((a, b) => b.created - a.created);
  } finally {
    db.close();
  }
};
export const describeAsset = async (
  id: string,
  description: string
): Promise<void> => {
  const db = await openNotebook();
  try {
    const tx = db.transaction("assets", "readwrite");
    const item = await tx.store.get(id);
    if (!item) {
      throw Error("File no longer in library.");
    }
    await Promise.all([
      tx.store.put({...item, description: description.trim()}),
      tx.done
    ]);
  } finally {
    db.close();
  }
};
export const assetFile = async (asset: Asset): Promise<File> => {
  if (!assetId.test(asset.id)) {
    throw Error("Invalid library ID.");
  }
  const dir = await directory();
  const file = await (
    await dir.getFileHandle(asset.blobKey ?? asset.id)
  ).getFile();
  if (file.size !== asset.size) {
    throw Error("The stored file is incomplete.");
  }
  // Keep a disk-backed File, including for multi-GB IQ. Assign the original
  // filename and type without reading its contents into JavaScript memory.
  return new File([file], asset.name, {
    type: asset.type,
    lastModified: asset.created
  });
};
export async function removeAsset(item: Asset): Promise<void> {
  const db = await openNotebook();
  const dir = await directory();
  try {
    const tx = db.transaction(["assets", "notes"], "readwrite");
    const linked = (await tx.objectStore("notes").getAll()).filter((n) =>
      referencedIds(n).has(item.id)
    );
    if (linked.length) {
      throw Error(
        "Remove references from " +
          linked.map((n) => n.title).join(", ") +
          " before deleting this file."
      );
    }
    await Promise.all([tx.objectStore("assets").delete(item.id), tx.done]);
    try {
      await dir.removeEntry(item.blobKey ?? item.id);
    } catch (e) {
      if (e instanceof DOMException && e.name === "NotFoundError") {
        return;
      }
      await db.put("assets", item);
      throw e;
    }
  } finally {
    db.close();
  }
}

// A fresh, immutable key per object. The catalog only exposes committed files.
const createObject = async () => {
  const id = crypto.randomUUID();
  const dir = await directory();
  const handle = await dir.getFileHandle(id, {create: true});
  const discard = async () => {
    await dir.removeEntry(id).catch(() => {});
  };
  try {
    const stream = await handle.createWritable();
    return {
      stream,
      id,
      discard,
      async abort() {
        try {
          await stream.abort();
        } catch {}
        await discard();
      }
    };
  } catch (e) {
    await discard();
    throw e;
  }
};
const publish = async (item: Asset) => {
  const db = await openNotebook();
  try {
    await db.add("assets", item);
    return item;
  } finally {
    db.close();
  }
};
export const stageFile = async (
  file: Blob
): Promise<{
  key: `${string}-${string}-${string}-${string}-${string}`;
  discard: () => Promise<void>;
}> => {
  const obj = await createObject();
  try {
    await file.stream().pipeTo(obj.stream);
    return {key: obj.id, discard: obj.discard};
  } catch (e) {
    await obj.abort();
    throw e;
  }
};
export const uploadFile = async (file: File): Promise<Asset> => {
  const staged = await stageFile(file);
  try {
    return await publish({
      id: staged.key,
      name: file.name,
      type: file.type,
      size: file.size,
      created: Date.now()
    });
  } catch (e) {
    await staged.discard();
    throw e;
  }
};
export async function librarySink(
  filename: string,
  expectedBytes: number,
  options: {folder?: string | undefined; title?: string | undefined} = {}
): Promise<RecordingSink> {
  const space = await storageSpace().catch(() => undefined);
  // Leave room for the catalog and browser overhead, even for open-ended captures.
  const capacity = space
    ? Math.max(0, space.available - 8 * 1024 * 1024)
    : Infinity;
  if (capacity < Math.max(1, expectedBytes)) {
    throw Error(
      "Insufficient estimated browser storage for this capture. Free space or choose a folder."
    );
  }
  const obj = await createObject();
  if (filename.endsWith(".wav")) {
    try {
      await obj.stream.seek(44);
    } catch (e) {
      await obj.abort();
      throw e;
    }
  }
  return {
    filename,
    mode: "library",
    capacity,
    write: (data) => obj.stream.write(data as Uint8Array<ArrayBuffer>),
    close: async (header) => {
      if (header) {
        await obj.stream.seek(0);
        await obj.stream.write(header);
      }
      await obj.stream.close();
      return undefined;
    },
    abort: () => obj.abort(),
    async saveMetadata(metadata, info, size, encodedBytes) {
      if (!size) {
        throw Error("No IQ samples were received.");
      }
      const mediaType = () => {
        if (info.audio) {
          if (info.opus) {
            return "audio/ogg";
          }
          return "audio/wav";
        }
        return "application/octet-stream";
      };
      const item = await publish({
        id: obj.id,
        name: filename,
        description: options.title,
        type: mediaType(),
        size: encodedBytes ?? (info.audio ? size + 44 : size),
        created: Date.parse(info.startedAt),
        ...(info.audio
          ? {
              audio: {
                info,
                seconds: size / PCM_BYTES
              }
            }
          : {recording: {info, metadata}})
      });
      // The catalog owns the file now. Never abort a published asset if the
      // optional note fails (e.g. a storage quota change).
      try {
        if (options.folder !== undefined) {
          const [{writeNote}, {recordingNote}] = await Promise.all([
            import("../notes/store"),
            import("./report")
          ]);
          const seed = recordingNote(item);
          await writeNote({
            ...seed,
            title: (options.title ? options.title + " · " : "") + seed.title,
            folder: options.folder,
            id: crypto.randomUUID(),
            updated: 0
          });
        }
      } catch (e) {
        return "File saved but could not create note. " + storageError(e);
      } finally {
        window.dispatchEvent(new Event("spectrum-recorded"));
      }
    }
  };
}

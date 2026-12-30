import {isRecord, parseRecord, isList, finite} from "../json";
import {validateSettings} from "../model";
import {type Asset, type Note} from "../library/db";
import {assetId, referencedIds} from "../library/links";
import {assetFile} from "../library/storage";
import {
  recordingFormat,
  recordingRate,
  recordingStride
} from "../recording/model";
import {parseNotebook, exportBackup} from "./backup";

// Optional portable envelope: magic, 32-bit little-endian JSON length, then
// UTF-8 manifest and concatenated files. Keep binary data as disk-backed
// Blob slices on both paths, including multi-gigabyte recordings.
const magic = "SDRNOTES1";
const maxHeader = 64 * 1024 * 1024;
export const linkedFiles = (notes: Note[], files: Asset[]): Asset[] => {
  const ids = new Set(notes.flatMap((n) => Array.from(referencedIds(n))));
  return files.filter((item) => ids.has(item.id));
};
export const notebookDownload = async (
  notes: Note[],
  folders: string[],
  files: Asset[],
  include: boolean
): Promise<{blob: Blob; extension: string}> => {
  const json = exportBackup(notes, folders);
  const linked = include ? linkedFiles(notes, files) : [];
  if (!linked.length) {
    return {
      blob: new Blob([json], {type: "application/json"}),
      extension: "json"
    };
  }
  const manifest = new Blob([
    JSON.stringify({
      notebook: parseRecord(json),
      files: linked.map(({blobKey: _blobKey, ...item}) => item)
    })
  ]);
  if (manifest.size > maxHeader) {
    throw Error("Backup manifest too large.");
  }
  const length = new ArrayBuffer(4);
  new DataView(length).setUint32(0, manifest.size, true);
  const parts: BlobPart[] = [magic, length, manifest];
  for (const item of linked) {
    parts.push(await assetFile(item));
  }
  return {
    blob: new Blob(parts, {type: "application/octet-stream"}),
    extension: "sdrnotes"
  };
};

const validateCapture = (item: Asset) => {
  const info = item.audio?.info ?? item.recording?.info;
  if (
    !info ||
    !["live", "test"].includes(info.source) ||
    typeof info.startedAt !== "string" ||
    !Number.isFinite(Date.parse(info.startedAt)) ||
    info.filename !== item.name ||
    !info.settings
  ) {
    throw Error("Invalid recording details in notes archive.");
  }
  validateSettings(info.settings);
  if (item.audio) {
    const {seconds} = item.audio;
    if (
      item.recording ||
      info.audio !== true ||
      !finite(seconds) ||
      seconds <= 0 ||
      item.type !== (info.opus ? "audio/ogg" : "audio/wav")
    ) {
      throw Error("Invalid audio entry in notes archive.");
    }
    return;
  }
  const metadata = item.recording?.metadata;
  if (typeof metadata !== "string" || metadata.length > 1024 * 1024) {
    throw Error("Invalid IQ metadata in notes archive.");
  }
  const sig = parseRecord(metadata);
  const first = isList(sig.annotations) ? sig.annotations[0] : undefined;
  const count = isRecord(first) ? first["core:sample_count"] : undefined;
  if (
    info.audio ||
    !["cu8", "cf32", "cs16"].includes(recordingFormat(info)) ||
    !isRecord(sig.global) ||
    recordingRate(info) !== sig.global["core:sample_rate"] ||
    sig.global["core:dataset"] !== item.name ||
    !finite(count) ||
    !Number.isSafeInteger(count) ||
    count * recordingStride(info) !== item.size
  ) {
    throw Error("Invalid IQ entry in notes archive.");
  }
};

const readEntry = (value: unknown, ids: Set<string>): Asset => {
  if (!isRecord(value)) {
    throw Error("Invalid file in notes archive.");
  }
  const item: Partial<Asset> = value;
  if (
    typeof item.id !== "string" ||
    !assetId.test(item.id) ||
    ids.has(item.id) ||
    typeof item.name !== "string" ||
    !item.name ||
    item.name.includes("/") ||
    item.name.includes("\0") ||
    typeof item.type !== "string" ||
    !finite(item.size) ||
    !Number.isSafeInteger(item.size) ||
    item.size < 0 ||
    !finite(item.created) ||
    !Number.isSafeInteger(item.created) ||
    !Number.isFinite(new Date(item.created).getTime()) ||
    (item.description !== undefined && typeof item.description !== "string") ||
    (item.recording !== undefined && !isRecord(item.recording)) ||
    (item.audio !== undefined && !isRecord(item.audio))
  ) {
    throw Error("Invalid file in notes archive.");
  }
  ids.add(item.id);
  const {id, name, type, size, created, description} = item;
  const asset: Asset = {id, name, type, size, created, description};
  if (item.recording) {
    asset.recording = item.recording;
  }
  if (item.audio) {
    asset.audio = item.audio;
  }
  if (asset.audio || asset.recording) {
    validateCapture(asset);
  }
  return asset;
};

export async function readBackup(file: Blob): Promise<{
  notes: Note[];
  folders: string[];
  files: {item: Asset; data: Blob}[];
}> {
  const files: {item: Asset; data: Blob}[] = [];
  if ((await file.slice(0, magic.length).text()) !== magic) {
    if (file.size > maxHeader) {
      throw Error("Choose a notebook JSON file or a .sdrnotes backup.");
    }
    return {...parseNotebook(await file.text()), files};
  }
  const start = magic.length + 4;
  if (file.size < start) {
    throw Error("Incomplete or invalid notebook archive.");
  }
  const length = new DataView(
    await file.slice(magic.length, start).arrayBuffer()
  ).getUint32(0, true);
  let offset = start + length;
  if (length > maxHeader || offset > file.size) {
    throw Error("Incomplete or invalid notebook archive.");
  }
  const manifest = parseRecord(await file.slice(start, offset).text());
  const notebook = parseNotebook(JSON.stringify(manifest.notebook));
  if (!isList(manifest.files)) {
    throw Error("Missing file list in notes archive.");
  }
  const ids = new Set<string>();
  for (const value of manifest.files) {
    const item = readEntry(value, ids);
    files.push({item, data: file.slice(offset, offset + item.size)});
    offset += item.size;
  }
  if (
    offset !== file.size ||
    linkedFiles(
      notebook.notes,
      files.map(({item}) => item)
    ).length !== files.length
  ) {
    throw Error("File list does not match this notebook archive.");
  }
  return {...notebook, files};
}

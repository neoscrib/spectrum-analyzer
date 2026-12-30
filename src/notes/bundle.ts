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
export function linkedFiles(notes: Note[], files: Asset[]) {
  const ids = new Set(notes.flatMap((n) => Array.from(referencedIds(n))));
  return files.filter((item) => ids.has(item.id));
}
export async function notebookDownload(
  notes: Note[],
  folders: string[],
  files: Asset[],
  include: boolean
) {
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
      notebook: JSON.parse(json),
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
}

function validateEntry(item: Asset, ids: Set<string>) {
  if (
    !item ||
    typeof item.id !== "string" ||
    !assetId.test(item.id) ||
    ids.has(item.id) ||
    typeof item.name !== "string" ||
    !item.name ||
    item.name.includes("/") ||
    item.name.includes("\0") ||
    typeof item.type !== "string" ||
    !Number.isSafeInteger(item.size) ||
    item.size < 0 ||
    !Number.isSafeInteger(item.created) ||
    !Number.isFinite(new Date(item.created).getTime()) ||
    (item.description !== undefined && typeof item.description !== "string")
  ) {
    throw Error("Invalid file in notes archive.");
  }
  ids.add(item.id);
  if (item.audio !== undefined) {
    const {info, seconds} = item.audio;
    validateSettings(info.settings);
    if (
      item.recording ||
      !info.audio ||
      !Number.isFinite(seconds) ||
      seconds <= 0 ||
      !["live", "test"].includes(info.source) ||
      !Number.isFinite(Date.parse(info.startedAt)) ||
      info.filename !== item.name ||
      item.type !== (info.opus ? "audio/ogg" : "audio/wav")
    ) {
      throw Error("Invalid audio entry in notes archive.");
    }
  }
  if (item.recording !== undefined) {
    const {info, metadata} = item.recording;
    validateSettings(info.settings);
    const sig = JSON.parse(metadata);
    if (
      info.audio ||
      typeof metadata !== "string" ||
      metadata.length > 1024 * 1024 ||
      !Number.isFinite(Date.parse(info.startedAt)) ||
      !["live", "test"].includes(info.source) ||
      info.filename !== item.name ||
      !["cu8", "cf32", "cs16"].includes(recordingFormat(info)) ||
      recordingRate(info) !== sig.global["core:sample_rate"] ||
      sig.global["core:dataset"] !== item.name ||
      sig.annotations[0]["core:sample_count"] * recordingStride(info) !==
        item.size
    ) {
      throw Error("Invalid IQ entry in notes archive.");
    }
  }
}
export async function readBackup(file: Blob) {
  const files: {item: Asset; data: Blob}[] = [];
  if ((await file.slice(0, magic.length).text()) !== magic) {
    if (file.size > maxHeader) {
      throw Error("Choose a notebook JSON file or a .sdrnotes backup.");
    }
    return {...parseNotebook(await file.text()), files};
  }
  const start = magic.length + 4;
  const length = new DataView(
    await file.slice(magic.length, start).arrayBuffer()
  ).getUint32(0, true);
  let offset = start + length;
  if (length > maxHeader || offset > file.size) {
    throw Error("Incomplete or invalid notebook archive.");
  }
  const manifest = JSON.parse(await file.slice(start, offset).text());
  const notebook = parseNotebook(JSON.stringify(manifest.notebook));
  if (!Array.isArray(manifest.files)) {
    throw Error("Missing file list in notes archive.");
  }
  const ids = new Set<string>();
  for (const item of manifest.files) {
    validateEntry(item, ids);
    files.push({item, data: file.slice(offset, offset + item.size)});
    offset += item.size;
  }
  if (
    offset !== file.size ||
    linkedFiles(notebook.notes, manifest.files).length !== files.length
  ) {
    throw Error("File list does not match this notebook archive.");
  }
  return {...notebook, files};
}

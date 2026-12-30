import type {Asset, Note} from "./db";
export const assetId =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function linkId(url?: string) {
  const id = url?.startsWith("attachment:") ? url.slice(11) : "";
  return assetId.test(id) ? id : "";
}
export function referencedIds(note: Note) {
  const ids = new Set(note.attachments);
  for (const match of note.body.matchAll(/(attachment:[a-f0-9-]+)\b/g)) {
    const id = linkId(match[1]);
    if (id) {
      ids.add(id);
    }
  }
  return ids;
}
export const isPicture = (item: Asset) =>
  /^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(item.type);
export function assetMarkdown(item: Asset, image = isPicture(item)) {
  const name = item.name
    .replace(/[\r\n]/g, " ")
    .replace(/[\\[\]`*_<>!]/g, "\\$&");
  return (image ? "!" : "") + "[" + name + "](attachment:" + item.id + ")";
}
export function fileSize(n: number) {
  if (n < 1024) {
    return n + " B";
  }
  if (n < 1e6) {
    return (n / 1000).toFixed(1) + " kB";
  }
  if (n < 1e9) {
    return (n / 1e6).toFixed(1) + " MB";
  }
  return (n / 1e9).toFixed(2) + " GB";
}

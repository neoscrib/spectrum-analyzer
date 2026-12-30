import type {GoesBatch, GoesFile, Strip} from "./model";

export interface Scan extends Omit<Strip, "pixels" | "y"> {
  rows: Map<number, Uint8Array>;
  first: number;
  end: number;
}
export type Archive = {
  status: Omit<GoesBatch, "strips" | "products">;
  scans: Scan[];
  files: GoesFile[];
};
const MB = 1024 * 1024;
const recent = <T>(
  items: T[],
  count: number,
  limit: number,
  bytes: (item: T) => number
) => {
  let total = 0;
  return items
    .slice(0, count)
    .filter((item) => (total += bytes(item)) <= limit);
};

// Apply every worker delta even when React batches multiple events on replay.
// Only changed row maps are copied. Missing pixels remain transparent on export.
export const addBatch = (
  previous: Archive | null,
  batch: GoesBatch
): Archive => {
  const {strips, products, ...status} = batch;
  const changed = new Map<string, Scan>();
  const scans = previous?.scans ?? [];
  for (const strip of strips) {
    const {pixels, y, ...info} = strip;
    let scan = changed.get(strip.key);
    if (!scan) {
      const old = scans.find((s) => s.key === strip.key);
      scan = {
        ...info,
        rows: new Map(old?.rows),
        first: old?.first ?? y,
        end: old?.end ?? y
      };
      changed.set(strip.key, scan);
    }
    for (let i = 0; i < pixels.length; i += scan.width) {
      const row = y + i / scan.width;
      scan.rows.set(row, pixels.subarray(i, i + scan.width));
      scan.first = Math.min(scan.first, row);
      scan.end = Math.max(scan.end, row + 1);
    }
  }
  return {
    status,
    scans: changed.size
      ? recent(
          [
            ...Array.from(changed.values()).reverse(),
            ...scans.filter((s) => !changed.has(s.key))
          ],
          16,
          96 * MB,
          (s) => s.width * s.rows.size
        )
      : scans,
    files: products.length
      ? recent(
          [...products.slice().reverse(), ...(previous?.files ?? [])],
          120,
          32 * MB,
          (f) => f.data.length
        )
      : (previous?.files ?? [])
  };
};

import {required} from "../required.ts";
import {expect, it} from "vitest";
import * as native from "../wasm/goes";
import {addBatch} from "./archive";
import {Assembler} from "./assembler";
import {demoPackets, multiplex} from "./fixtures";

it("retains a bounded history of distinct scans and products while updating rows immutably", () => {
  const frames = multiplex(demoPackets(0), 0);
  const a = new Assembler(native);
  frames.forEach((f) => a.push(f, 0));
  const {products, strips, ...counts} = a.take();
  const batch = {
    ...counts,
    source: "live" as const,
    seconds: 1,
    rate: 2400000,
    locked: true,
    offset: 0,
    quality: 1,
    valid: frames.length,
    rejected: 0,
    corrected: 0,
    viterbi: 0,
    constellation: new Float32Array(),
    products: Array.from({length: 121}, (_, i) => ({
      ...required(products[0]),
      seconds: i
    })),
    strips: Array.from({length: 17}, (_, i) => ({
      ...required(strips[0]),
      key: String(i)
    }))
  };
  const snapshot = addBatch(null, batch);
  expect(snapshot.files).toHaveLength(120);
  expect(snapshot.files.at(-1)?.seconds).toBe(1);
  expect(snapshot.scans).toHaveLength(16);
  expect(snapshot.scans.at(-1)?.key).toBe("1");
  const next = addBatch(snapshot, {
    ...batch,
    products: [],
    strips: [{...required(strips[1]), key: "1"}]
  });
  expect(required(next.scans[0]).key).toBe("1");
  expect(required(next.scans[0]).rows.size).toBeGreaterThan(
    snapshot.scans.at(-1)!.rows.size
  );
  const large = new Uint8Array(8 * 1024 * 1024);
  const capped = addBatch(snapshot, {
    ...batch,
    strips: [],
    products: batch.products.slice(0, 5).map((f) => ({...f, data: large}))
  });
  expect(capped.files).toHaveLength(4);
});

// Offline CU8 replay at the app's block size. No wall pacing or live search
// budget. Writes diagnostics without IQ, position, or navigation payloads.
import {createReadStream} from "node:fs";
import {readFile, writeFile, mkdir} from "node:fs/promises";
import {dirname, join, basename} from "node:path";
import assert from "node:assert/strict";
import {loadWasm} from "./wasm-receivers.mjs";
import {GpsDiagnostics} from "../src/gps/diagnostics.ts";
import {gpsDefaults, GPS_L1, validateGps} from "../src/gps/model.ts";

const [metadata, override] = process.argv.slice(2);
assert(
  metadata,
  "Provide a single-capture CU8 .sigmf-meta path and optionally a dwell count"
);
const {global: g, captures} = JSON.parse(await readFile(metadata, "utf8"));
assert.equal(g["core:datatype"], "cu8");
assert.equal(captures.length, 1);
assert.equal(captures[0]["core:sample_start"] ?? 0, 0);
const fs = g["core:sample_rate"];
const center = captures[0]["core:frequency"];
const path = join(
  dirname(metadata),
  basename(g["core:dataset"] ?? metadata.replace(/\.sigmf-meta$/, ".cu8"))
);
const opts = {...gpsDefaults, ...g["spectrum:gps"]};
if (override) {
  opts.noncoherent = Number(override);
}
validateGps(opts);
const dir =
  process.env.GPS_OUTPUT || "artifacts/gps/loss/replay-" + opts.noncoherent;
await mkdir(dir, {recursive: true});
const engine = process.env.GPS_WASM_MODULE || "gps_simd";
const module = await loadWasm(engine);
const {memory} = await module.default();
const reference = Date.parse(captures[0]["core:datetime"]);
const approximateWeek = Number.isFinite(reference)
  ? Math.floor((reference - Date.UTC(1980, 0, 6)) / 604800000)
  : undefined;
const rx = new module.GpsReceiver(
  JSON.stringify({...opts, approximateWeek}),
  fs,
  GPS_L1 - center,
  0
);
const log = new GpsDiagnostics({
  source: "replay",
  revision: 1,
  format: "cu8",
  center,
  sampleRate: fs,
  options: opts,
  reason: "Offline CU8 replay"
});
const groups = [];
let sample = 0;
let last = -Infinity;
let heap = memory.buffer.byteLength;
let priorEnd;
let fixes = 0;
let batch;
function saveGroup() {
  if (!log.status.count) {
    return;
  }
  const {event} = log.report();
  const stats = {
    at: event.triggerSample / fs,
    first: Math.min(...event.losses.map((l) => l.firstAbnormal.sample)) / fs,
    prns: event.losses.map((l) => l.declaration.prn),
    excessMs: event.clockExcessMs,
    pairedPrns: event.clockEvidence.length
  };
  groups[log.status.count - 1] = stats;
}
for await (const iq of createReadStream(path, {highWaterMark: 131072})) {
  const start = performance.now();
  const n = rx.process(iq, sample);
  const search = performance.now();
  rx.search(opts.workBudget);
  const done = performance.now();
  const trace = rx.diagnostics();
  const status = sample + n - last >= fs * 0.5;
  if (status) {
    batch = JSON.parse(rx.status());
    if (batch.fix) {
      fixes++;
    }
    last = sample + n;
  }
  const totalMs = performance.now() - start;
  let i = 0;
  let q = 0;
  let p = 0;
  let clips = 0;
  for (let sampleIndex = 0; sampleIndex < iq.length / 2; sampleIndex++) {
    const a = (iq[2 * sampleIndex] - 127.5) / 128;
    const b = (iq[2 * sampleIndex + 1] - 127.5) / 128;
    i += a;
    q += b;
    p += a * a + b * b;
    clips +=
      Number(Math.abs(a) === 127.5 / 128) + Number(Math.abs(b) === 127.5 / 128);
  }
  const heapBytes = memory.buffer.byteLength;
  log.record(
    {
      trace,
      engine,
      firstSample: sample,
      limited: false,
      dcI: i / n,
      dcQ: q / n,
      trackingMs: search - start,
      captureStartMs: performance.timeOrigin + start,
      startMs: performance.timeOrigin + start,
      workerGapMs: priorEnd === undefined ? undefined : start - priorEnd,
      searchStartMs: performance.timeOrigin + search,
      acquisitionMs: done - search,
      totalMs,
      heapBytes,
      heapGrowthBytes: heapBytes - heap
    },
    n,
    10 * Math.log10(p / n + 1e-12),
    (clips * 50) / n,
    performance.now() - start,
    0,
    undefined,
    undefined,
    status ? batch : undefined
  );
  priorEnd = start + totalMs;
  heap = heapBytes;
  sample += n;
  if (status && log.status.count) {
    saveGroup();
  }
}
log.stop("Replay complete");
saveGroup();
batch = JSON.parse(rx.status());
rx.free();
const summary = {
  sample,
  seconds: sample / fs,
  options: opts,
  losses: batch.losses,
  gaps: batch.gaps,
  fixSnapshots: fixes,
  groups
};
await writeFile(join(dir, "summary.json"), JSON.stringify(summary, null, 2));
await writeFile(join(dir, "latest.json"), JSON.stringify(log.report()));
console.table(groups);
console.log({
  seconds: sample / fs,
  losses: batch.losses,
  gaps: batch.gaps,
  fixes,
  groups: groups.length
});

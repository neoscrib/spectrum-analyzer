import assert from "node:assert/strict";
import {open, readFile, writeFile, mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
await mkdir("artifacts/gps-performance", {recursive: true});
const variants = [
  ...(process.env.GPS_BASELINE_DIR
    ? [["baseline", process.env.GPS_BASELINE_DIR, "gps"]]
    : []),
  ["scalar", "src/wasm", "gps"],
  ["simd", "src/wasm", "gps_simd"]
];
const summary = (values) => {
  const s = values.slice().sort((a, b) => a - b);
  return {
    meanMs: values.reduce((a, b) => a + b) / values.length,
    p50Ms: s[Math.floor(s.length * 0.5)],
    p95Ms: s[Math.floor(s.length * 0.95)],
    maximumMs: s.at(-1)
  };
};
let recorded;
if (process.env.GPS_SIM_CAPTURE) {
  const file = await open(process.env.GPS_SIM_CAPTURE, "r");
  recorded = Buffer.alloc(2400000 * 5 * 4);
  const result = await file.read(recorded, 0, recorded.length, 0);
  assert.equal(result.bytesRead, recorded.length);
  await file.close();
}
const results = [];
for (const [label, directory, name] of variants) {
  const m = await import(pathToFileURL(resolve(directory, name + ".js")));
  await m.default({
    module_or_path: await readFile(resolve(directory, name + "_bg.wasm"))
  });
  const source = new m.GpsTestSource();
  const iq = source.process(0, 65536);
  const receiver = new m.GpsReceiver("{}", 2400000, 0, 0);
  const acquisition = [];
  const ingestion = [];
  for (let block = 0; block < 350; block++) {
    let start = performance.now();
    receiver.process(iq, block * 65536);
    const processed = performance.now();
    receiver.search(4);
    const end = performance.now();
    if (block >= 50) {
      ingestion.push(processed - start);
      acquisition.push(end - processed);
    }
  }
  const status = JSON.parse(receiver.status());
  assert.equal(status.gaps, 0);
  assert.equal(status.channels.length, 0);
  assert.equal(status.fix, null);
  const result = {
    label,
    sampleRate: 2400000,
    acquisition: summary(acquisition),
    ingestion: summary(ingestion),
    searched: status.acquisition.searched
  };
  receiver.free();
  source.free();
  if (recorded) {
    const options = {
      prns: [1, 7, 8, 13, 14, 15, 17, 19, 21, 27, 28, 30],
      maxChannels: 12,
      approximateWeek: 2190
    };
    const tracking = new m.GpsReceiver(JSON.stringify(options), 2400000, 0, 1);
    const times = [];
    for (let at = 0; at < recorded.length; at += 65536 * 4) {
      const iq = recorded.subarray(at, at + 65536 * 4);
      const start = performance.now();
      tracking.process(iq, at / 4);
      const time = performance.now() - start;
      if (at / 4 < 2400000 * 3) {
        tracking.search(16);
      } else {
        times.push(time);
      }
    }
    const status = JSON.parse(tracking.status());
    assert(status.channels.filter((c) => c.state === "tracking").length >= 8);
    result.tracking = {channels: status.channels.length, ...summary(times)};
    tracking.free();
  }
  results.push(result);
}
await writeFile(
  "artifacts/gps-performance/comparison.json",
  JSON.stringify(results, null, 2)
);
console.log(JSON.stringify(results, null, 2));

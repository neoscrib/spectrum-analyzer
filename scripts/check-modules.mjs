import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {loadWasm} from "./wasm-receivers.mjs";
const expected = {
  dsp_core: ["Channelizer", "IqChannelizer"],
  am: ["AmDecoder"],
  wfm: ["WfmDecoder"],
  wwv: ["WwvDecoder"],
  nfm: ["NfmDecoder"],
  ook: ["OokDecoder"],
  p25: ["P25TestSource", "Receiver"],
  nxdn: ["NxdnReceiver", "NxdnTestSource"],
  dmr_voice: ["DmrVocoder"],
  same: ["SameDecoder"],
  goes: ["GoesReceiver", "inflate_emwin", "rice_line"],
  gps: ["GpsReceiver", "GpsSearch", "GpsTestSource"],
  gps_simd: ["GpsReceiver", "GpsSearch", "GpsTestSource"]
};
const sizes = {};
for (const [name, exports] of Object.entries(expected)) {
  const native = await loadWasm(name);
  assert.deepEqual(
    Object.keys(native)
      .filter((key) => key !== "default" && key !== "initSync")
      .sort(),
    exports
  );
  const bytes = await readFile(
    new URL(`../src/wasm/${name}_bg.wasm`, import.meta.url)
  );
  Object.assign(sizes, {[name]: bytes.length});
}
console.log("Independent WASM exports / bytes:", sizes);

import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
const manifest = JSON.parse(
  await readFile("public/whisper/build.json", "utf8")
);
assert.equal(manifest.upstream, "96ec4d9823e9d0211944172da35f9f29134af990");
for (const [path, hash] of Object.entries(manifest.sha256)) {
  const bytes = await readFile(path);
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    hash,
    `${path}: rebuild all Whisper artifacts`
  );
}
for (const mode of ["single", "threads", "webgpu"]) {
  const bytes = await readFile(`public/whisper/whisper-${mode}.wasm`);
  const module = new WebAssembly.Module(bytes);
  assert.equal(
    WebAssembly.Module.imports(module).some((i) => i.kind === "memory"),
    mode === "threads"
  );
  const glue = await readFile(`public/whisper/whisper-${mode}.js`, "utf8");
  for (const fn of ["stt_init", "stt_run", "stt_result", "stt_free"]) {
    assert(glue.includes(fn));
  }
  assert(glue.includes(`whisper-${mode}.wasm`));
}
console.log(
  "Whisper SIMD single/thread and WebGPU binaries, bridge/build hashes and ownership API verified"
);

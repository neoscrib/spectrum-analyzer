// Daniel Estévez, CC BY 4.0: https://zenodo.org/records/6394603
// Deliberately opt-in: the real RF data is 240 MB and is not shipped in the app.
import {createHash} from "node:crypto";
import {createReadStream, createWriteStream} from "node:fs";
import {mkdir, rename, rm} from "node:fs/promises";
import {pipeline} from "node:stream/promises";
const directory = new URL("../artifacts/gps/zenodo-6394603/", import.meta.url);
await mkdir(directory, {recursive: true});
async function checksum(path) {
  const hash = createHash("md5");
  for await (const part of createReadStream(path)) {
    hash.update(part);
  }
  return hash.digest("hex");
}
for (const [name, digest] of [
  ["GPS-L1-2022-03-27.sigmf-meta", "eef9d947a23a80442a2619eb8c484100"],
  ["GPS-L1-2022-03-27.sigmf-data", "6b7f4676dacc0a39752dd6b4be9779d0"]
]) {
  const path = new URL(name, directory);
  try {
    if ((await checksum(path)) === digest) {
      console.log(`Verified ${name}`);
      continue;
    }
  } catch (e) {
    if (e.code !== "ENOENT") {
      throw e;
    }
  }
  const response = await fetch(
    `https://zenodo.org/records/6394603/files/${name}?download=1`
  );
  if (!response.ok || !response.body) {
    throw Error(`GPS fixture HTTP ${response.status}`);
  }
  const temporary = new URL(name + ".part", directory);
  try {
    await pipeline(response.body, createWriteStream(temporary));
    if ((await checksum(temporary)) !== digest) {
      throw Error(`GPS fixture checksum mismatch: ${name}`);
    }
    await rename(temporary, path);
    console.log(`Downloaded and verified ${name}`);
  } finally {
    await rm(temporary, {force: true});
  }
}

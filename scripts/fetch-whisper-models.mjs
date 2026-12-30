import {mkdir, readFile, writeFile, rename, rm} from "node:fs/promises";
import {createHash} from "node:crypto";
import {speechModel} from "../src/transcription/models.ts";
const directory = "artifacts/whisper/models";
await mkdir(directory, {recursive: true});
for (const id of process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["tiny.en-q5_1", "base.en-q5_1", "base.en", "silero-v6.2.0"]) {
  const model = speechModel(id);
  const path = `${directory}/${id}.bin`;
  const valid = (data) =>
    data.length === model.bytes &&
    createHash("sha256").update(data).digest("hex") === model.sha256;
  if (await readFile(path).then(valid, () => false)) {
    console.log(`${id}: pinned model already saved`);
    continue;
  }
  console.log(`${id}: downloading ${(model.bytes / 1048576).toFixed(1)} MiB`);
  const response = await fetch(model.url);
  if (!response.ok) {
    throw Error(`Model download: ${response.status}`);
  }
  const data = Buffer.from(await response.arrayBuffer());
  if (!valid(data)) {
    throw Error(`Model integrity failed: ${id}`);
  }
  try {
    await writeFile(path + ".partial", data);
    await rename(path + ".partial", path);
  } finally {
    await rm(path + ".partial", {force: true});
  }
}

import {expect, it} from "vitest";
import {exportBackup} from "./backup";
import {parseRecord} from "../json";
import {linkedFiles, readBackup} from "./bundle";
import {note, image, info} from "../library/library.fixture";

it("includes explicitly attached and inline assets only once in the backup", () => {
  const unlinked = {...image, id: crypto.randomUUID()};
  const extra = {...image, id: crypto.randomUUID()};
  const linked = linkedFiles(
    [{...note, attachments: [image.id, extra.id]}],
    [image, extra, unlinked]
  );
  expect(linked).toEqual([image, extra]);
});

const envelope = (entry: unknown): Blob => {
  const manifest = new Blob([
    JSON.stringify({
      notebook: parseRecord(exportBackup([note])),
      files: [entry]
    })
  ]);
  const bytes = new ArrayBuffer(4);
  new DataView(bytes).setUint32(0, manifest.size, true);
  return new Blob(["SDRNOTES1", bytes, manifest, new Uint8Array(image.size)]);
};

it("validates file sizes and drops supplied storage keys before staging a restore", async () => {
  const archive = await readBackup(
    envelope({...image, blobKey: "foreign-key"})
  );
  expect(archive.files[0]?.data.size).toBe(image.size);
  expect(archive.files[0]?.item.blobKey).toBeUndefined();
  await expect(
    readBackup(envelope({...image, size: image.size + 1}))
  ).rejects.toThrow(/File list/);
  await expect(readBackup(new Blob(["SDRNOTES1"]))).rejects.toThrow(
    /Incomplete/
  );
});
it("requires the SigMF count to agree with the recorded sample format", async () => {
  const iq = (count: unknown) =>
    envelope({
      ...image,
      name: info.filename,
      type: "application/octet-stream",
      recording: {
        info,
        metadata: JSON.stringify({
          global: {"core:sample_rate": 2400000, "core:dataset": info.filename},
          annotations: [{"core:sample_count": count}]
        })
      }
    });
  await expect(readBackup(iq("6"))).rejects.toThrow(/Invalid IQ/);
  await expect(readBackup(iq(3))).rejects.toThrow(/Invalid IQ/);
  expect(
    (await readBackup(iq(6))).files[0]?.item.recording?.info.filename
  ).toBe(info.filename);
});

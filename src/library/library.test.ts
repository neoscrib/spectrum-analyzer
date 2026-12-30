import {describe, it, expect, vi} from "vitest";
import {defaults} from "../model";
import {type Asset} from "./db";
import {assetMarkdown, linkId, referencedIds, isPicture} from "./links";
import {folderPath, moveTree, ancestors} from "../notes/folders";
import {parseNotebook, exportBackup} from "../notes/backup";
import {notebookDownload, readBackup} from "../notes/bundle";
import {supportsReplay} from "./replay";
import {passNote} from "./report";
import {CaptureRecorder} from "../recording/recorder";
import type {RecordingSink} from "../recording/model";

const image: Asset = {
  id: crypto.randomUUID(),
  name: "scan [2].png",
  created: 10,
  type: "image/png",
  size: 12
};
const note = {
  id: "a",
  title: "Satellites",
  body: assetMarkdown(image),
  folder: "Meteor-M/December",
  updated: 4
};
const info = {
  settings: defaults,
  source: "test" as const,
  filename: "iq.cu8",
  startedAt: new Date().toISOString()
};
describe("File references", () => {
  it("accepts only local IDs and escapes Markdown delimiters", () => {
    expect(linkId("attachment:" + image.id)).toBe(image.id);
    expect(linkId("attachment:../" + image.id)).toBe("");
    expect(linkId("https://example.org/" + image.id)).toBe("");
    expect(note.body).toBe("![scan \\[2\\].png](attachment:" + image.id + ")");
    expect(isPicture({...image, type: "image/svg+xml"})).toBe(false);
    const ids = referencedIds({
      ...note,
      attachments: [image.id],
      body: note.body + " " + assetMarkdown(image, false)
    });
    expect([...ids]).toEqual([image.id]);
  });
  it("keeps folder ancestors, empty folders, relative file IDs and old JSON", async () => {
    const n = {...note, attachments: [image.id]};
    const {blob, extension} = await notebookDownload(
      [n],
      ["Empty"],
      [image],
      false
    );
    expect(extension).toBe("json");
    const loaded = await readBackup(blob);
    expect(loaded.notes).toEqual([n]);
    expect(loaded.folders).toEqual(["Empty", "Meteor-M", "Meteor-M/December"]);
    expect(() =>
      parseNotebook(exportBackup([{...note, attachments: ["../bad"]}]))
    ).toThrow(/Invalid note/i);
    expect(
      parseNotebook(
        JSON.stringify({
          format: "spectrum-operator-notes",
          version: 1,
          notes: []
        })
      )
    ).toEqual({notes: [], folders: []});
  });
  it("moves only descendants and rejects cycles, invalid and duplicate paths", () => {
    const dirs = ["A", "A/B", "A/B/C", "AB", "X"];
    expect(moveTree(dirs, "A", "X/Q")).toEqual([
      ["A", "X/Q"],
      ["A/B", "X/Q/B"],
      ["A/B/C", "X/Q/B/C"]
    ]);
    expect(() => moveTree(dirs, "A", "A/B/D")).toThrow(/new path/i);
    expect(() => moveTree(dirs, "A", "X")).toThrow(/new path/i);
    expect(ancestors(folderPath(" A/ B /C "))).toEqual(["A", "A/B", "A/B/C"]);
    for (const path of [" ", "a//b", "A/..", "/A"]) {
      expect(() => folderPath(path)).toThrow(/folder name/i);
    }
  });
});
describe("Library IQ", () => {
  it("uses actual capture settings for a linked pass and labels a generated source", () => {
    const recorded = {
      ...info,
      settings: {...defaults, gain: 31, decoder: "meteor" as const}
    };
    const iq = {
      ...image,
      id: crypto.randomUUID(),
      type: "application/octet-stream",
      name: "signal.cu8",
      recording: {info: recorded, metadata: ""}
    };
    const report = passNote(
      {...recorded.settings, gain: 16},
      null,
      [image],
      iq,
      "replay"
    );
    expect(report).toMatchObject({
      folder: "Meteor-M",
      attachments: [image.id, iq.id],
      body: expect.stringContaining("31 dB gain")
    });
    expect(report).toMatchObject({
      body: expect.stringContaining("Generated IQ test")
    });
  });
  function sink(): RecordingSink {
    return {
      mode: "library",
      filename: info.filename,
      capacity: 11,
      write: async () => {},
      close: async () => undefined,
      abort: vi.fn<() => Promise<void>>(async () => {}),
      saveMetadata: vi.fn<(data: string) => Promise<void>>(async () => {})
    };
  }
  it("caps the contiguous prefix at estimated space, independently of the download limit", async () => {
    const storage = sink();
    const rec = new CaptureRecorder(storage, info, 0, () => {}, {
      memory: 2,
      queue: 30
    });
    rec.push(new ArrayBuffer(14));
    await rec.finish("stopped");
    expect(rec.state).toMatchObject({
      phase: "complete",
      bytes: 10,
      written: 10,
      metadataSaved: true,
      reason: "Estimated library space limit reached"
    });
    expect(storage.saveMetadata).toHaveBeenCalledWith(
      rec.state.metadata,
      rec.state.info,
      10
    );
  });
  it("discards unpublished data when the catalog cannot be saved", async () => {
    const storage = sink();
    storage.saveMetadata = async () => {
      throw Error("out of space");
    };
    const rec = new CaptureRecorder(storage, info, 0, () => {});
    rec.push(new ArrayBuffer(4));
    await rec.finish("done");
    expect(storage.abort).toHaveBeenCalledOnce();
    expect(rec.state).toMatchObject({
      phase: "error",
      dataSaved: false,
      metadataSaved: false
    });
  });
  it("offers decoder replay only when supported", () => {
    expect(supportsReplay(info)).toBe(true);
    expect(
      supportsReplay({...info, settings: {...defaults, decoder: "ook"}})
    ).toBe(false);
    expect(
      supportsReplay({...info, settings: {...defaults, sampleRate: 10e6}})
    ).toBe(false);
  });
});

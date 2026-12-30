import {required} from "../required.ts";
import {describe, expect, it} from "vitest";
import {exportBackup, parseBackup, planImport} from "./backup";
import type {Note} from "./store";

const first: Note = {
  id: "a",
  title: "Récepteurs 📻",
  body: "## Weekends\n\n- **461.150 MHz**\n- 162.425 MHz (NFM)\n",
  decoder: "dmr",
  updated: 1750000000000
};
const second: Note = {
  id: "b",
  title: "Stations",
  body: "",
  updated: first.updated - 1
};

describe("Operator's Notes backups", () => {
  it("round-trips IDs, Markdown, optional default decoders and edit times", () => {
    const notes = [first, second];
    expect(parseBackup(exportBackup(notes))).toEqual(notes);
    expect(planImport([], parseBackup(exportBackup(notes)))).toEqual({
      additions: notes,
      copies: 0,
      skipped: 0
    });
    expect(parseBackup(exportBackup([]))).toEqual([]);
  });

  it("rejects unrelated files, invalid rows, duplicate IDs and unknown versions", () => {
    const backup = JSON.parse(exportBackup([first]));
    expect(() => parseBackup("not json")).toThrow(/JSON/);
    expect(() => parseBackup('{"notes":[]}')).toThrow(/backup/);
    expect(() => parseBackup(JSON.stringify({...backup, version: 2}))).toThrow(
      /version/
    );
    for (const invalid of [
      null,
      first,
      {...second, id: ""},
      {...second, title: "  "},
      {...second, body: false},
      {...second, decoder: "unknown"},
      {...second, updated: 0},
      {...second, updated: 9e15}
    ]) {
      const file = JSON.stringify({...backup, notes: [first, invalid]});
      expect(() => parseBackup(file)).toThrow(/position 2/);
    }
  });

  it("keeps both versions of conflicting edits and skips repeated imports", () => {
    const local = {...first, decoder: "nfm" as const};
    const incoming = [first, second];
    const {additions, copies, skipped} = planImport([local], incoming);
    expect(copies).toBe(1);
    expect(skipped).toBe(0);
    expect(additions[0]).toEqual({
      ...first,
      id: expect.any(String),
      title: "Récepteurs 📻 (imported)"
    });
    expect(required(additions[0]).id).not.toBe(first.id);
    expect(additions[1]).toEqual(second);
    expect(planImport([local, ...additions], incoming)).toEqual({
      additions: [],
      copies: 0,
      skipped: 2
    });
    expect(
      planImport([first], [{...first, id: "c", updated: first.updated + 1}])
        .skipped
    ).toBe(1);
  });
});

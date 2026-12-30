import {required} from "../required.ts";
import {own} from "../own";
import {beforeEach, afterEach, expect, it, vi} from "vitest";
import {DOMParser} from "@xmldom/xmldom";
import {newSite, loadProfiles} from "./profiles";
import {defaults} from "../model";
import {policyBitmap} from "./model";
import {exportSdrtrunk, parseSdrtrunk} from "./xml";
import {
  exportRadioAliases,
  mergeRadioAliases,
  radioAliasResolver,
  validateRadioAliases,
  validRadioId,
  type RadioAlias
} from "./radio-aliases";

beforeEach(() => vi.stubGlobal("DOMParser", DOMParser));
afterEach(() => vi.unstubAllGlobals());
const alias = (id: number, name = "Radio", max?: number): RadioAlias => ({
  id,
  name,
  group: 'Units & "Ops"',
  ...(max === undefined ? {} : {max})
});

it("validates the full 24-bit radio address space independently of talkgroups", () => {
  expect(validRadioId(16777215)).toBe(true);
  for (const id of [0, -1, 16777216, 1.5, NaN]) {
    expect(() => validateRadioAliases([alias(id)])).toThrow(/radio alias/i);
  }
  expect(() => validateRadioAliases([alias(42), alias(42)])).toThrow(
    /Duplicate/
  );
  expect(() => validateRadioAliases([alias(42, "x".repeat(241))])).toThrow(
    /radio alias/i
  );
  expect(() => validateRadioAliases([alias(42, "Invalid", 41)])).toThrow(
    /radio alias/i
  );
});
it("resolves exact IDs before ranges and narrower ranges before broader ones", () => {
  const aliases = [
    alias(1, "All radios", 0xffffff),
    alias(100, "Fleet", 200),
    alias(142, "Unit 142")
  ];
  const resolve = radioAliasResolver(aliases);
  expect(
    [1, 141, 142, 143, 200, 201, 0xffffff].map((id) => resolve(id)?.name)
  ).toEqual([
    "All radios",
    "Fleet",
    "Unit 142",
    "Fleet",
    "Fleet",
    "All radios",
    "All radios"
  ]);
  const exported = exportRadioAliases(aliases);
  expect(exported).toHaveLength(5);
  for (let i = 1; i < exported.length; i++) {
    expect(exported.at(i)!.id).toBeGreaterThan(
      required(exported[i - 1]).max ?? required(exported[i - 1]).id
    );
  }
  const resolvedExport = radioAliasResolver(exported);
  for (const id of [1, 99, 100, 141, 142, 143, 200, 201, 0xffffff]) {
    expect(resolvedExport(id)?.name).toBe(resolve(id)?.name);
  }
});
it("merges explicit imports and ID edits without deleting other radio aliases or ranges", () => {
  const original = [alias(1, "Fleet", 100), alias(42, "Old"), alias(1000000)];
  const merged = mergeRadioAliases(original, [alias(42, "New & <name>")]);
  expect(merged).toHaveLength(3);
  expect(radioAliasResolver(merged)(42)?.name).toBe("New & <name>");
  expect(required(original[1]).name).toBe("Old");
});
it("imports native SDRTrunk radio and radioRange IDs under the selected alias list", () => {
  const xml = `<playlist version="4" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
    <alias list="County" name="Deputy &amp; &quot;42&quot;" group="Patrol"><id xsi:type="radio" protocol="APCO25" value="1000042"/><id type="talkgroup" protocol="APCO25" value="42"/><id type="priority" priority="-1"/></alias>
    <alias list="County" name="Fleet" group="Units"><id xsi:type="radioRange" protocol="APCO25" min="2000000" max="2999999"/></alias>
    <alias list="Other" name="Other network"><id type="radio" protocol="APCO25" value="1000042"/></alias>
    <alias list="County" name="Other protocol"><id type="radio" protocol="DMR" value="42"/></alias>
  </playlist>`;
  const imported = parseSdrtrunk(xml);
  expect(imported.radioLists.County).toEqual([
    {id: 1000042, name: 'Deputy & "42"', group: "Patrol"},
    {id: 2000000, max: 2999999, name: "Fleet", group: "Units"}
  ]);
  expect(required(imported.radioLists.Other)[0]?.name).toBe("Other network");
  expect(imported.lists.County).toHaveLength(1);
  expect(required(imported.lists.County)[0]).toMatchObject({
    id: 42,
    listen: false
  });
});
it.each(["__proto__", "constructor", "toString"])(
  "keeps %s as an ordinary imported list name",
  (name) => {
    const xml = `<playlist version="4">
   <alias list="${name}" name="Patrol"><id type="radio" protocol="APCO25" value="42"/></alias>
   <alias list="${name}" name="Dispatch"><id type="talkgroup" protocol="APCO25" value="17"/></alias>
 </playlist>`;
    const {lists, radioLists} = parseSdrtrunk(xml);
    expect(Object.getPrototypeOf(lists)).toBeNull();
    expect(Object.getPrototypeOf(radioLists)).toBeNull();
    expect(own(lists, name)).toMatchObject([{id: 17, name: "Dispatch"}]);
    expect(own(radioLists, name)).toMatchObject([{id: 42, name: "Patrol"}]);
  }
);
it("round-trips escaped radio aliases and overlapping ranges without affecting talkgroup listening", () => {
  const radioAliases = [
    alias(1, "Fleet", 100),
    alias(42, "Deputy & <42>"),
    alias(0xffffff, 'Maximum "radio"')
  ];
  const config = {...newSite(853075000), defaultListen: false, radioAliases};
  const xml = exportSdrtrunk(config, 853075000);
  expect(xml).toContain('type="radio" protocol="APCO25" value="42"');
  expect(xml).toContain('type="radioRange" protocol="APCO25"');
  expect(xml).toContain("Deputy &amp; &lt;42&gt;");
  const parsed = parseSdrtrunk(xml);
  const list = required(parsed.sites[0]).aliasList;
  const resolve = radioAliasResolver(own(parsed.radioLists, list)!);
  expect(resolve(42)).toMatchObject({
    id: 42,
    name: "Deputy & <42>",
    group: 'Units & "Ops"'
  });
  expect(resolve(43)?.name).toBe("Fleet");
  expect(resolve(0xffffff)?.name).toBe('Maximum "radio"');
  expect(policyBitmap({...config, rules: own(parsed.lists, list)!})).toEqual(
    policyBitmap(config)
  );
});
it("rejects out-of-range IDs from playlists before applying an import", () => {
  for (const id of [0, 16777216]) {
    expect(() =>
      parseSdrtrunk(
        `<playlist version="4"><alias list="A" name="Invalid"><id type="radio" protocol="APCO25" value="${id}"/></alias></playlist>`
      )
    ).toThrow(/radio alias/i);
  }
});
it("loads saved radio aliases and migrates configurations created before they existed", () => {
  const {radioAliases: _radioAliases, ...old} = newSite(853075000);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) =>
      key === "spectrum-armer-v1" ? JSON.stringify(old) : null
  });
  expect(required(loadProfiles(defaults).sites[0]).radioAliases).toEqual([]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) =>
      key === "spectrum-armer-v1"
        ? JSON.stringify({...old, radioAliases: [alias(1000042, "Deputy")]})
        : null
  });
  expect(required(loadProfiles(defaults).sites[0]).radioAliases).toEqual([
    alias(1000042, "Deputy")
  ]);
});

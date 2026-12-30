import {required} from "../required.ts";
import {afterEach, expect, it, vi} from "vitest";
import {defaults, readSettings} from "../model";
import {
  importSite,
  loadProfiles,
  loadSeen,
  minnesotaArmer,
  newSite,
  PROFILE_KEY,
  saveSite,
  seenKey,
  siteFor
} from "./profiles";
import {type ImportedPlaylist, exportSdrtrunk} from "./xml";

afterEach(() => vi.unstubAllGlobals());

const storage = (saved: Record<string, unknown>) => {
  vi.stubGlobal("localStorage", {
    getItem: (key: string) =>
      Object.hasOwn(saved, key) ? JSON.stringify(Reflect.get(saved, key)) : null
  });
};

it("starts without a Minnesota profile even for a matching control frequency", () => {
  storage({});
  expect(loadProfiles(defaults).sites).toEqual([]);
  const blank = newSite(853075000);
  expect(blank).toMatchObject({
    controls: [853075000],
    rules: [],
    radioAliases: [],
    defaultListen: true,
    siteName: ""
  });
  expect(blank.directoryId).toBeUndefined();
  expect(exportSdrtrunk(blank, required(blank.controls[0]))).not.toMatch(
    /ARMER|Ogilvie|Kanabec/
  );
  const {
    directoryId: _directoryId,
    systemName: _systemName,
    ...starter
  } = minnesotaArmer;
  storage({"spectrum-armer-v1": starter});
  expect(loadProfiles(defaults).sites).toHaveLength(0);
});

it("migrates saved tuning and the legacy profile once, leaving history on the primary control", () => {
  const seen = [{id: 6620, frequency: 853312500, count: 13, lastSeen: 1}];
  const saved: Record<string, unknown> = {
    "spectrum-settings": {
      decoder: "armer",
      armerAutoCenter: false,
      channel: 853875000,
      center: 853850000,
      bandwidth: 12500,
      gain: 22.9
    },
    "spectrum-armer-v1": {
      ...minnesotaArmer,
      defaultListen: false,
      autoControl: true,
      maxVoices: 6,
      radioAliases: [{id: 42, name: "Unit", group: "Crew"}]
    },
    "spectrum-armer-seen-v1": seen
  };
  storage(saved);
  const settings = readSettings();
  expect(settings).toMatchObject({
    decoder: "p25",
    channel: 853875000,
    center: 853850000,
    p25AutoCenter: false,
    gain: 22.9
  });
  const profiles = loadProfiles(settings);
  expect(profiles.lastControl).toBe(853875000);
  expect(siteFor(profiles.sites, 853875000)).toMatchObject({
    defaultListen: false,
    autoControl: true,
    autoCenter: false,
    maxVoices: 6,
    directoryId: 3508,
    radioAliases: [{id: 42, name: "Unit"}]
  });
  expect(loadSeen(853075000, true)).toEqual(seen);
  expect(loadSeen(770000000, false)).toEqual([]);
  saved[seenKey(853075000)] = [];
  expect(loadSeen(853075000, true)).toEqual([]);
  Object.assign(saved, {
    [PROFILE_KEY]: saveSite(profiles, {
      ...required(profiles.sites[0]),
      siteName: "Edited after migration"
    })
  });
  expect(required(loadProfiles(settings).sites[0]).siteName).toBe(
    "Edited after migration"
  );
});

it("isolates imports, rejects overlapping sites and preserves the original primary on alternate import", () => {
  const site = {...newSite(155531250), controls: [155531250, 155543750]};
  const sites = [minnesotaArmer, site];
  const playlist: ImportedPlaylist = {
    sites: [
      {
        name: "New",
        system: "Public & Safety",
        aliasList: "A",
        supported: true,
        frequencies: [155543750]
      }
    ],
    lists: {A: [{id: 1, name: "Other", group: "Other", origin: "import"}]},
    radioLists: {A: [{id: 42, name: "Van", group: "Transit"}]}
  };
  const imported = importSite(sites, playlist, 0);
  expect(imported.controls).toEqual(site.controls);
  expect(imported.rules).toEqual(playlist.lists.A);
  expect(imported.radioAliases).toEqual(playlist.radioLists.A);
  const xml = exportSdrtrunk(imported, 155543750);
  expect(xml).toContain('system="Public &amp; Safety"');
  expect(xml).not.toMatch(/ARMER|Kanabec/);
  required(playlist.sites[0]).frequencies.push(853075000);
  expect(() => importSite(sites, playlist, 0)).toThrow(/more than one/);
  required(playlist.sites[0]).frequencies = [];
  expect(() => importSite(sites, playlist, 0)).toThrow(/supported P25/);
  expect(() =>
    saveSite({sites}, {...site, controls: [155531250, 853875000]})
  ).toThrow(/another/);
});

import {parseRecord, isRecord, isList, finite} from "../json";
import {own} from "../own";
import type {Settings} from "../model";
import {
  mergeAliases,
  validateRules,
  voiceLimit,
  validId,
  type P25Config,
  type SeenTalkgroup,
  type TalkgroupRule
} from "./model";
import {mergeRadioAliases, validateRadioAliases} from "./radio-aliases";
import type {ImportedPlaylist} from "./xml";
import minnesotaAliases from "./minnesota-armer.json";

export const PROFILE_KEY = "spectrum-p25-v1";
export const MAX_CONTROLS = 32;
export interface P25Profiles {
  sites: P25Config[];
  lastControl?: number;
  /** The only profile allowed to read the original unscoped history. */
  legacyPrimary?: number;
}

export const newSite = (control: number): P25Config => ({
  siteName: "",
  controls: [control],
  defaultListen: true,
  rules: [],
  radioAliases: []
});

export const minnesotaArmer = {
  ...newSite(853075000),
  controls: [853075000, 853875000] as [number, number],
  systemName: "ARMER",
  siteName: "Ogilvie 5-75",
  directoryId: 3508,
  rules: minnesotaAliases as TalkgroupRule[]
} satisfies P25Config;

// Preserve narrow channel steps while retaining four decimals for whole kHz.
export const controlMHz = (hz: number): string =>
  (hz / 1e6).toFixed(6).replace(/0{1,2}$/, "");

export const validControl = (hz: number): boolean =>
  Number.isInteger(hz) && hz >= 24e6 && hz <= 1766e6;

export const siteFor = (
  sites: readonly P25Config[],
  hz: number
): P25Config | undefined => {
  return sites.find((site) => site.controls.includes(hz));
};

// The first control is a stable key. Alternates share this profile and history.
export const saveSite = (
  profiles: P25Profiles,
  site: P25Config
): P25Profiles => {
  const sites = profiles.sites.filter(
    (s) => s.controls[0] !== site.controls[0]
  );
  if (site.controls.some((hz) => siteFor(sites, hz))) {
    throw Error("A control frequency already belongs to another saved site.");
  }
  return {...profiles, sites: [site, ...sites]};
};

export const importSite = (
  sites: P25Config[],
  playlist: ImportedPlaylist,
  index: number
): P25Config => {
  const site =
    Number.isInteger(index) && index >= 0
      ? playlist.sites.at(index)
      : undefined;
  if (!site?.supported || site.frequencies[0] === undefined) {
    throw Error("Choose a supported P25 tuner channel.");
  }
  const matches = sites.filter((s) =>
    site.frequencies.some((hz) => s.controls.includes(hz))
  );
  if (matches.length > 1) {
    throw Error(
      "This playlist spans more than one saved site. Check its control frequencies."
    );
  }
  const target = matches[0] ?? newSite(site.frequencies[0]);
  const controls = [...new Set([...target.controls, ...site.frequencies])];
  if (controls.length > MAX_CONTROLS) {
    throw Error("Use at most 32 control frequencies per site.");
  }
  return {
    ...target,
    controls,
    siteName: site.name.slice(0, 160),
    systemName: site.system.slice(0, 160) || target.systemName,
    rules: mergeAliases(
      target.rules,
      own(playlist.lists, site.aliasList) ?? []
    ),
    radioAliases: mergeRadioAliases(
      target.radioAliases ?? [],
      own(playlist.radioLists, site.aliasList) ?? []
    )
  };
};

const parseSite = (value: unknown): P25Config => {
  if (!isRecord(value)) {
    throw Error("Invalid saved P25 site.");
  }
  const data: Partial<P25Config> = value;
  validateRules(data.rules);
  validateRadioAliases(data.radioAliases ?? []);
  if (
    typeof data.defaultListen !== "boolean" ||
    typeof data.siteName !== "string" ||
    data.siteName.length > 160 ||
    (data.systemName != null && typeof data.systemName !== "string") ||
    !Array.isArray(data.controls) ||
    !data.controls.length ||
    data.controls.length > MAX_CONTROLS ||
    !data.controls.every(validControl)
  ) {
    throw Error("Invalid saved P25 site.");
  }
  return {
    ...data,
    defaultListen: data.defaultListen,
    siteName: data.siteName,
    rules: data.rules,
    controls: [...new Set(data.controls)],
    autoControl: data.autoControl === true,
    autoCenter: data.autoCenter !== false,
    radioAliases: data.radioAliases ?? [],
    maxVoices: voiceLimit({
      ...data,
      rules: data.rules,
      defaultListen: data.defaultListen
    })
  };
};

export const loadProfiles = (settings: Settings): P25Profiles => {
  const profiles: P25Profiles = {sites: []};
  try {
    const saved = localStorage.getItem(PROFILE_KEY);
    if (saved) {
      const data = parseRecord(saved);
      if (!isList(data.sites)) {
        throw Error("Invalid P25 profiles.");
      }
      for (const candidate of data.sites) {
        try {
          const site = parseSite(candidate);
          if (!site.controls.some((hz) => siteFor(profiles.sites, hz))) {
            profiles.sites.push(site);
          }
        } catch {
          /* A damaged profile does not invalidate other sites. */
        }
      }
      if (
        finite(data.legacyPrimary) &&
        profiles.sites.some((s) => s.controls[0] === data.legacyPrimary)
      ) {
        profiles.legacyPrimary = data.legacyPrimary;
      }
      if (finite(data.lastControl) && validControl(data.lastControl)) {
        profiles.lastControl = data.lastControl;
      }
      return profiles;
    }

    // Read the old keys once without modifying them. The old app wrote its
    // starter site even for users who had never opened the decoder.
    const legacy = localStorage.getItem("spectrum-armer-v1");
    if (!legacy) {
      if (
        settings.decoder === "p25" &&
        !settings.p25AutoCenter &&
        validControl(settings.channel)
      ) {
        profiles.sites.push({
          ...newSite(settings.channel),
          autoCenter: false
        });
        profiles.lastControl = settings.channel;
      }
      return profiles;
    }
    const site = parseSite(JSON.parse(legacy));
    site.autoCenter = settings.p25AutoCenter;
    const isOgilvie =
      site.siteName === minnesotaArmer.siteName &&
      site.controls.includes(minnesotaArmer.controls[0]);
    if (isOgilvie) {
      site.systemName = minnesotaArmer.systemName;
      site.directoryId = minnesotaArmer.directoryId;
    }
    const unused =
      settings.decoder !== "p25" &&
      isOgilvie &&
      !site.autoControl &&
      site.autoCenter &&
      site.defaultListen &&
      !site.radioAliases?.length &&
      site.maxVoices === voiceLimit(minnesotaArmer) &&
      JSON.stringify(site.controls) ===
        JSON.stringify(minnesotaArmer.controls) &&
      JSON.stringify(site.rules) === JSON.stringify(minnesotaArmer.rules) &&
      !localStorage.getItem("spectrum-armer-seen-v1");
    if (!unused) {
      profiles.sites.push(site);
      profiles.legacyPrimary = site.controls[0]!;
      profiles.lastControl = site.controls.includes(settings.channel)
        ? settings.channel
        : profiles.legacyPrimary;
    }
  } catch {
    /* Storage can be unavailable. */
  }
  return profiles;
};

export const seenKey = (primary: number): string =>
  `spectrum-p25-seen-v1:${primary}`;

const seenEntry = (r: unknown): r is SeenTalkgroup =>
  isRecord(r) &&
  finite(r.id) &&
  validId(r.id) &&
  finite(r.count) &&
  finite(r.lastSeen) &&
  finite(r.frequency) &&
  (r.source === undefined || finite(r.source)) &&
  (r.message === undefined || typeof r.message === "string") &&
  (r.encrypted === undefined ||
    r.encrypted === null ||
    typeof r.encrypted === "boolean");
export const loadSeen = (primary: number, legacy: boolean): SeenTalkgroup[] => {
  try {
    const data: unknown = JSON.parse(
      localStorage.getItem(seenKey(primary)) ??
        (legacy ? localStorage.getItem("spectrum-armer-seen-v1") : null) ??
        "[]"
    );
    return isList(data) ? data.filter(seenEntry).slice(-2000) : [];
  } catch {
    return [];
  }
};

import {expect, it, vi} from "vitest";
import {
  GPS_L2,
  l2Defaults,
  gpsDefaults,
  validateGps,
  GPS_L1,
  GPS_BANDWIDTH
} from "./model";
import {
  applyGpsOptions,
  readSettings,
  defaults,
  moveCenter,
  validateSettings
} from "../model";
import {inspectCu8Replay} from "../recording/replay";
import {sourceDefaults, validateSourceDecoder} from "../sources/model";

const settings = {
  ...defaults,
  decoder: "gps" as const,
  center: GPS_L1,
  channel: GPS_L1,
  bandwidth: GPS_BANDWIDTH
};
it("uses fixed L1 tuning while retaining independent capture-center control", () => {
  expect(() => validateSettings(settings)).not.toThrow();
  const moved = moveCenter(settings, GPS_L1 - 100000);
  expect(moved.channel).toBe(GPS_L1);
  expect(() => validateSettings(moved)).not.toThrow();
  expect(() =>
    validateSourceDecoder(settings, {
      ...sourceDefaults("spyserver"),
      nativeRate: 768000
    })
  ).toThrow(/MSPS/);
});
it("bounds the acquisition workload and resolves code/PRN settings", () => {
  expect(() => validateGps(gpsDefaults)).not.toThrow();
  expect(() => validateGps({...gpsDefaults, prns: [12]})).not.toThrow();
  for (const value of [
    {prns: [1, 1]},
    {prns: [33]},
    {prns: []},
    {workBudget: 100},
    {coherentMs: 2, dopplerStepHz: 500},
    {noncoherent: 0},
    {pfa: 0}
  ]) {
    expect(() => validateGps({...gpsDefaults, ...value})).toThrow(
      /GPS PRNs|GPS acquisition/i
    );
  }
});
it("imports the published legacy CI16 SigMF format and preserves its sub-millisecond UTC timestamp", async () => {
  const file = new File([new Uint8Array(16384)], "gps.sigmf-data");
  const datetime = "2022-03-27T11:32:04.2147593125";
  const meta = new File(
    [
      JSON.stringify({
        global: {
          "core:datatype": "ci16",
          "core:sample_rate": 4000000,
          "core:hw": "USRP B205mini"
        },
        captures: [
          {
            "core:frequency": GPS_L1,
            "core:sample_start": 0,
            "core:datetime": datetime
          }
        ]
      })
    ],
    "gps.sigmf-meta"
  );
  const request = await inspectCu8Replay(file, meta, settings);
  expect(request.source.format).toBe("cs16");
  expect(request.source.sampleRate).toBe(4000000);
  expect(request.source.referenceTime).toBe(datetime + "Z");
  expect(request.source.metadata).toHaveProperty(
    "global.core:hw",
    "USRP B205mini"
  );
  expect(request.settings.sampleRate).toBe(4000000);
  expect(() => validateSettings(request.settings)).not.toThrow();
});
it("rejects incomplete samples, ambiguous unsupported types, retuned files and too-narrow recordings", async () => {
  const file = new File([new Uint8Array(4096)], "gps.bin");
  for (const global of [
    {"core:datatype": "ci16_be", "core:sample_rate": 4000000},
    {"core:datatype": "__proto__", "core:sample_rate": 4000000},
    {"core:datatype": "cu8", "core:sample_rate": 1000000}
  ]) {
    const meta = new File([JSON.stringify({global})], "gps.sigmf-meta");
    await expect(inspectCu8Replay(file, meta, settings)).rejects.toThrow(
      /GPS replay|accepts CU8/i
    );
  }
  await expect(
    inspectCu8Replay(
      new File([new Uint8Array(6)], "short.cs16"),
      undefined,
      settings,
      undefined,
      "cs16"
    )
  ).rejects.toThrow(/incomplete/);
  const retuned = new File(
    [
      JSON.stringify({
        global: {"core:datatype": "ci16_le", "core:sample_rate": 4000000},
        captures: [{"core:sample_start": 0}, {"core:sample_start": 1000}]
      })
    ],
    "retuned.sigmf-meta"
  );
  await expect(inspectCu8Replay(file, retuned, settings)).rejects.toThrow(
    /fixed-frequency/
  );
});
it("keeps band preferences separate and preserves legacy L1 channel limits", () => {
  expect(gpsDefaults.maxChannels).toBe(16);
  expect(l2Defaults.maxChannels).toBe(16);
  vi.stubGlobal("localStorage", {
    getItem: () =>
      JSON.stringify({...settings, gps: {maxChannels: 8, prns: [3, 5]}})
  });
  try {
    const old = readSettings();
    expect(old.gps.signal).toBe("l1");
    expect(old.gps.maxChannels).toBe(8);
    const l2 = applyGpsOptions(old, l2Defaults);
    expect(l2.center).toBe(GPS_L2);
    expect(l2.channel).toBe(GPS_L2);
    expect(l2.gpsAlternate).toEqual(old.gps);
    expect(() => validateSettings(l2)).not.toThrow();
    expect(() => validateSettings({...l2, channel: GPS_L1})).toThrow(
      /1227.600/
    );
    expect(applyGpsOptions(l2, l2.gpsAlternate!).gps).toEqual(old.gps);
  } finally {
    vi.unstubAllGlobals();
  }
});
it("checks CM code assignments, integration bounds and L2 SigMF coverage", async () => {
  expect(() =>
    validateGps({
      ...l2Defaults,
      prns: [1, 63, 159, 210],
      dopplerStepHz: 12.5,
      noncoherent: 4
    })
  ).not.toThrow();
  for (const o of [
    {prns: [0]},
    {prns: [64]},
    {prns: [158]},
    {prns: [211]},
    {coherentMs: 1},
    {noncoherent: 8},
    {dopplerStepHz: 500},
    {maxChannels: 17}
  ]) {
    expect(() => validateGps({...l2Defaults, ...o})).toThrow(
      /L2C codes|GPS acquisition/i
    );
  }
  const file = new File([new Uint8Array(32)], "l2.cu8");
  const meta = new File(
    [
      JSON.stringify({
        global: {"core:datatype": "cu8", "core:sample_rate": 2400000},
        captures: [{"core:sample_start": 0, "core:frequency": GPS_L2 + 100000}]
      })
    ],
    "l2.sigmf-meta"
  );
  const req = await inspectCu8Replay(
    file,
    meta,
    applyGpsOptions(settings, l2Defaults)
  );
  expect(req.source.sampleRate).toBe(2400000);
  expect(req.settings.channel).toBe(GPS_L2);
  expect(req.settings.center).toBe(GPS_L2 + 100000);
  await expect(inspectCu8Replay(file, meta, settings)).rejects.toThrow(
    /selected GPS signal/
  );
});

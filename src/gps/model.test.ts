import { expect, it } from "vitest";
import { gpsDefaults, validateGps, GPS_L1, GPS_BANDWIDTH } from "./model";
import { defaults, moveCenter, validateSettings } from "../model";
import { inspectCu8Replay } from "../recording/replay";
import { sourceDefaults, validateSourceDecoder } from "../sources/model";

const settings = {
  ...defaults,
  decoder: "gps" as const,
  center: GPS_L1,
  channel: GPS_L1,
  bandwidth: GPS_BANDWIDTH,
};
it("uses fixed L1 tuning while retaining independent capture-center control", () => {
  expect(() => validateSettings(settings)).not.toThrow();
  const moved = moveCenter(settings, GPS_L1 - 100000);
  expect(moved.channel).toBe(GPS_L1);
  expect(() => validateSettings(moved)).not.toThrow();
  expect(() =>
    validateSourceDecoder(settings, {
      ...sourceDefaults("spyserver"),
      nativeRate: 768000,
    }),
  ).toThrow(/MSPS/);
});
it("bounds the acquisition workload and resolves code/PRN settings", () => {
  expect(() => validateGps(gpsDefaults)).not.toThrow();
  expect(() => validateGps({ ...gpsDefaults, prns: [12] })).not.toThrow();
  for (const value of [
    { prns: [1, 1] },
    { prns: [33] },
    { prns: [] },
    { workBudget: 100 },
    { coherentMs: 2, dopplerStepHz: 500 },
    { noncoherent: 0 },
    { pfa: 0 },
  ])
    expect(() => validateGps({ ...gpsDefaults, ...value })).toThrow();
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
          "core:hw": "USRP B205mini",
        },
        captures: [
          {
            "core:frequency": GPS_L1,
            "core:sample_start": 0,
            "core:datetime": datetime,
          },
        ],
      }),
    ],
    "gps.sigmf-meta",
  );
  const request = await inspectCu8Replay(file, meta, settings);
  expect(request.source.format).toBe("cs16");
  expect(request.source.sampleRate).toBe(4000000);
  expect(request.source.referenceTime).toBe(datetime + "Z");
  expect(request.source.metadata).toHaveProperty(
    "global.core:hw",
    "USRP B205mini",
  );
  expect(request.settings.sampleRate).toBe(4000000);
  expect(() => validateSettings(request.settings)).not.toThrow();
});
it("rejects incomplete samples, ambiguous unsupported types, retuned files and too-narrow recordings", async () => {
  const file = new File([new Uint8Array(4096)], "gps.bin");
  for (const global of [
    { "core:datatype": "ci16_be", "core:sample_rate": 4000000 },
    { "core:datatype": "__proto__", "core:sample_rate": 4000000 },
    { "core:datatype": "cu8", "core:sample_rate": 1000000 },
  ]) {
    const meta = new File([JSON.stringify({ global })], "gps.sigmf-meta");
    await expect(inspectCu8Replay(file, meta, settings)).rejects.toThrow();
  }
  await expect(
    inspectCu8Replay(
      new File([new Uint8Array(6)], "short.cs16"),
      undefined,
      settings,
      undefined,
      "cs16",
    ),
  ).rejects.toThrow(/incomplete/);
  const retuned = new File(
    [
      JSON.stringify({
        global: { "core:datatype": "ci16_le", "core:sample_rate": 4000000 },
        captures: [{ "core:sample_start": 0 }, { "core:sample_start": 1000 }],
      }),
    ],
    "retuned.sigmf-meta",
  );
  await expect(inspectCu8Replay(file, retuned, settings)).rejects.toThrow(
    /fixed-frequency/,
  );
});

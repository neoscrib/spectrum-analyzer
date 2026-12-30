import {expect, it} from "vitest";
import {adsbDefaults} from "./model";
import {inspectCu8Replay} from "../recording/replay";
import {defaults, validateSettings} from "../model";

it("imports fixed-rate SigMF without guessing capture year or changing frequency", async () => {
  const iq = new File([new Uint8Array(4096)], "capture.sigmf-data");
  const meta = new File(
    [
      JSON.stringify({
        global: {"core:datatype": "cu8", "core:sample_rate": 2400000},
        captures: [
          {
            "core:sample_start": 0,
            "core:frequency": 1090000000,
            "core:datetime": "2020-01-02T03:04:05Z"
          }
        ]
      })
    ],
    "capture.sigmf-meta"
  );
  const r = await inspectCu8Replay(iq, meta, defaults);
  expect(r.source.referenceTime).toBe("2020-01-02T03:04:05Z");
  expect(r.source.center).toBe(1090000000);
});

it("rejects mismatched rate, multiple captures and malformed IQ", async () => {
  const iq = new File([new Uint8Array(4096)], "iq");
  for (const global of [
    {"core:datatype": "cu8", "core:sample_rate": 2000000},
    {"core:datatype": "cs16", "core:sample_rate": 2400000}
  ]) {
    await expect(
      inspectCu8Replay(
        iq,
        new File([JSON.stringify({global})], "meta"),
        defaults
      )
    ).rejects.toThrow(/CU8 recordings/i);
  }
  await expect(
    inspectCu8Replay(new File([new Uint8Array(3)], "iq"), undefined, defaults)
  ).rejects.toThrow(/complete interleaved/i);
});

it("validates options and full-rate capture compatibility", () => {
  expect(() =>
    validateSettings({
      ...defaults,
      decoder: "adsb",
      center: 1090000000,
      channel: 1090000000,
      bandwidth: 2000000
    })
  ).not.toThrow();
  expect(() =>
    validateSettings({
      ...defaults,
      adsb: {...adsbDefaults, receiver: {lat: NaN, lon: 0}}
    })
  ).toThrow(/coordinates/i);
});

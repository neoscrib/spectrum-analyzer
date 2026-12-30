import {expect, it} from "vitest";
import {aisDefaults, AIS_CENTER, validateAis} from "./model";
import {defaults, moveCenter, validateSettings} from "../model";
import {inspectCu8Replay} from "../recording/replay";
import {sourceDefaults, validateSourceDecoder} from "../sources/model";

it("uses fixed AIS frequencies, validates coverage and imports variable-rate SigMF metadata", async () => {
  const s = {
    ...defaults,
    decoder: "ais" as const,
    center: AIS_CENTER,
    channel: AIS_CENTER,
    bandwidth: 75000
  };
  expect(() => validateSettings(s)).not.toThrow();
  expect(() =>
    validateSourceDecoder(s, {
      ...sourceDefaults("spyserver"),
      nativeRate: 80000
    })
  ).toThrow(/96 kSPS/);
  expect(moveCenter(s, AIS_CENTER - 100000).channel).toBe(AIS_CENTER);
  expect(() =>
    validateSettings({...s, sampleRate: 62500, span: 50000})
  ).toThrow(/96/);
  expect(() => validateAis({...aisDefaults, expireSeconds: 0})).toThrow(
    /AIS expiration/i
  );
  const file = new File([new Uint8Array(4096)], "ais.cs16");
  const meta = new File(
    [
      JSON.stringify({
        global: {
          "core:datatype": "ci16_le",
          "core:sample_rate": 250000,
          "core:hw": "SDRangel reference"
        },
        captures: [
          {
            "core:frequency": AIS_CENTER,
            "core:sample_start": 0,
            "core:datetime": "2021-05-04T11:30:31Z"
          }
        ]
      })
    ],
    "ais.sigmf-meta"
  );
  const request = await inspectCu8Replay(file, meta, s);
  expect(request.source.format).toBe("cs16");
  expect(request.source.sampleRate).toBe(250000);
  expect(request.source.metadata).toHaveProperty(
    "global.core:hw",
    "SDRangel reference"
  );
  expect(() => validateSettings(request.settings)).not.toThrow();
});

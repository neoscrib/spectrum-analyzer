import {required} from "../required.ts";
import {expect, it} from "vitest";
import {defaults} from "../model";
import {inspectIqReplay} from "./replay";

const file = new File([new Uint8Array(32768)], "capture.sigmf-data");
const metadata = (datatype: string) => {
  return {
    global: {
      "core:datatype": datatype,
      "core:sample_rate": 4000000,
      "custom:receiver": {model: "test"}
    },
    captures: [
      {
        "core:sample_start": 0,
        "core:frequency": 1575420000,
        "core:datetime": "2022-03-27T11:32:04.2147593125Z"
      }
    ]
  };
};
const metaFile = (value: unknown) =>
  new File([JSON.stringify(value)], "capture.sigmf-meta");
it.each(["cu8", "ci16_le", "cf32_le"])(
  "inspects %s spectrum IQ without losing metadata, rate or capture time precision",
  async (datatype) => {
    const meta = metadata(datatype);
    const request = await inspectIqReplay(file, metaFile(meta), {
      ...defaults,
      decoder: "none"
    });
    expect(request.source.sampleRate).toBe(4000000);
    expect(request.source.referenceTime).toBe(
      required(meta.captures[0])["core:datetime"]
    );
    expect(request.source.metadata).toEqual(meta);
    expect(request.settings.center).toBe(1575420000);
    expect(request.settings.channel).toBe(request.settings.center);
  }
);
it("retains complete provenance for fixed-rate audio replay as well", async () => {
  const meta = metadata("cu8");
  meta.global["core:sample_rate"] = 2400000;
  const request = await inspectIqReplay(file, metaFile(meta), {
    ...defaults,
    decoder: "am"
  });
  expect(request.source.metadata).toEqual(meta);
  expect(request.source.referenceTime).toBe(
    required(meta.captures[0])["core:datetime"]
  );
});
it.each([
  {datatype: "constructor"},
  {datatype: "__proto__"},
  {datatype: ["cu8"]}
])("rejects invalid SigMF datatypes such as %j", async ({datatype}) => {
  const meta = metadata("cu8");
  const invalid = {
    ...meta,
    global: {...meta.global, "core:datatype": datatype}
  };
  await expect(
    inspectIqReplay(file, metaFile(invalid), {...defaults, decoder: "none"})
  ).rejects.toThrow(/accepts CU8/);
});
it("rejects malformed captures, non-finite raw rates and partial float samples before starting playback", async () => {
  for (const captures of [{}, [null], ["bad"], [[]]]) {
    await expect(
      inspectIqReplay(file, metaFile({...metadata("cu8"), captures}), {
        ...defaults,
        decoder: "none"
      })
    ).rejects.toThrow(/capture/i);
  }
  for (const rate of [NaN, Infinity, -1, 20000001]) {
    await expect(
      inspectIqReplay(file, undefined, {
        ...defaults,
        decoder: "none",
        sampleRate: rate
      })
    ).rejects.toThrow(/sample rate/);
  }
  await expect(
    inspectIqReplay(
      new File([new Uint8Array(10)], "short.cf32"),
      undefined,
      {...defaults, decoder: "none"},
      undefined,
      "cf32"
    )
  ).rejects.toThrow(/incomplete/);
  await expect(
    inspectIqReplay(
      file,
      undefined,
      {...defaults, decoder: "wfm"},
      undefined,
      "cf32"
    )
  ).rejects.toThrow(/CU8 at 2.4/);
});

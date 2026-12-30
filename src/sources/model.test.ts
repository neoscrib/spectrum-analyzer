import {expect, it, vi} from "vitest";
import {
  readSourceOptions,
  sourceDefaults,
  validateReceiver,
  validateSourceDecoder
} from "./model";
import {defaults} from "../model";

it("validates actual hardware ranges independently of normalized decoder sample rate", () => {
  const hf = {
    ...sourceDefaults("soapy"),
    nativeRate: 768000,
    minHz: 500000,
    maxHz: 31e6,
    frequencyRanges: [
      [500000, 31e6],
      [60e6, 260e6]
    ] as [number, number][]
  };
  expect(() => validateReceiver({center: 40e6, gain: 20, ppm: 0}, hf)).toThrow(
    /tuning range/
  );
  expect(() =>
    validateSourceDecoder(
      {
        ...defaults,
        center: 25e6,
        channel: 25e6,
        decoder: "am",
        bandwidth: 10000
      },
      hf
    )
  ).not.toThrow();
  expect(() =>
    validateSourceDecoder(
      {
        ...defaults,
        center: 25e6,
        channel: 25.5e6,
        decoder: "am",
        bandwidth: 10000
      },
      hf
    )
  ).toThrow(/capture/);
  expect(() =>
    validateSourceDecoder(
      {
        ...defaults,
        center: 100e6,
        channel: 100e6,
        decoder: "p25",
        bandwidth: 12500
      },
      hf
    )
  ).toThrow(/2.4 MSPS/);
});

it("normalizes saved receiver options without restoring tokens or unknown sample formats", () => {
  const stored = {
    kind: "spyserver",
    token: "secret",
    url: "sdr://example.org:5555",
    args: 7,
    iqFormat: "invalid",
    spyBandwidth: 125000
  };
  vi.stubGlobal("localStorage", {getItem: () => JSON.stringify(stored)});
  try {
    expect(readSourceOptions()).toEqual({
      kind: "spyserver",
      url: stored.url,
      args: "",
      iqFormat: "cu8",
      spyBandwidth: 125000
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

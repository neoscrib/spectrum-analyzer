import {expect, it} from "vitest";
import {SearchSampler} from "./sampler";
import {SEARCH_FFT, type SearchDwell} from "./model";

it.each(["cs16", "cf32"] as const)(
  "measures brief FFT activity using %s complex samples rather than byte pairs",
  (format) => {
    const sampler = new SearchSampler(
      {
        id: 1,
        revision: 1,
        usableRate: 2400000,
        seconds: 0.01,
        reactionSeconds: 0
      },
      433000000,
      2400000,
      format
    );
    const samples = new Float32Array(65536 * 2);
    for (let n = 0; n < 65536; n++) {
      samples[2 * n] = 0.25 * Math.cos((2 * Math.PI * 128 * n) / SEARCH_FFT);
      samples[2 * n + 1] =
        0.25 * Math.sin((2 * Math.PI * 128 * n) / SEARCH_FFT);
    }
    const iq = new Uint8Array(
      format === "cf32"
        ? samples.buffer
        : Int16Array.from(samples, (x) => Math.round(x * 32768)).buffer
    );
    let result: SearchDwell | undefined;
    for (let n = 0; n < 12 && !result; n++) {
      result = sampler.push(iq)?.result;
    }
    expect(result).toBeDefined();
    const peak = result!.peak.indexOf(Math.max(...result!.peak));
    expect(peak).toBe(SEARCH_FFT / 2 + 128);
    expect(result!.clipping).toBe(0);
  }
);

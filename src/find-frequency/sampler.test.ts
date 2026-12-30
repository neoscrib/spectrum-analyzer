import {it, expect} from "vitest";
import {SearchSampler} from "./sampler";
import {SEARCH_FFT, type SearchDwell} from "./model";
import {rate} from "./search.fixture";

it("retains a sub-millisecond burst that display averaging could miss, and excludes retune/reaction samples", () => {
  const cmd = {
    id: 7,
    revision: 2,
    usableRate: rate,
    seconds: 0.02,
    reactionSeconds: 0.01
  };
  const s = new SearchSampler(cmd, 434e6, rate);
  const skip = Math.ceil(rate * 0.13);
  const count = skip + s.targetFrames * SEARCH_FFT;
  const iq = new Uint8Array(count * 2).fill(128);
  // Strong signal confined to discarded settling/reaction time.
  for (let n = 0; n < skip; n++) {
    iq[2 * n] = 128 + Math.round(80 * Math.cos(2 * Math.PI * 0.2 * n));
    iq[2 * n + 1] = 128 + Math.round(80 * Math.sin(2 * Math.PI * 0.2 * n));
  }
  // Only one valid short FFT contains this different signal.
  for (let n = skip + SEARCH_FFT; n < skip + 2 * SEARCH_FFT; n++) {
    iq[2 * n] = 128 + Math.round(50 * Math.cos(2 * Math.PI * 0.1 * n));
    iq[2 * n + 1] = 128 + Math.round(50 * Math.sin(2 * Math.PI * 0.1 * n));
  }
  let result: SearchDwell | undefined;
  for (let at = 0; at < iq.length; at += 8192) {
    result = s.push(iq.subarray(at, at + 8192))?.result ?? result;
  }
  expect(result).toBeDefined();
  const burst = SEARCH_FFT / 2 + Math.round(0.1 * SEARCH_FFT);
  const discard = SEARCH_FFT / 2 + Math.round(0.2 * SEARCH_FFT);
  expect(result!.peak.at(burst)!).toBeGreaterThan(result!.mean.at(burst)! * 10);
  expect(result!.hits.at(burst)!).toBe(1);
  expect(result!.peak.at(discard)!).toBeLessThan(1e-7);
  expect(result!.seconds).toBeCloseTo((s.targetFrames * SEARCH_FFT) / rate);
});

it("uses the actual higher capture rate for short FFT measurements", () => {
  const sampleRate = 20000000;
  const center = 600000000;
  const s = new SearchSampler(
    {
      id: 2,
      revision: 3,
      usableRate: sampleRate,
      seconds: 0.0002,
      reactionSeconds: 0
    },
    center,
    sampleRate
  );
  s.push(new Uint8Array(Math.ceil(0.12 * sampleRate) * 2).fill(128));
  const iq = new Uint8Array(s.targetFrames * SEARCH_FFT * 2);
  for (let n = 0; n < iq.length / 2; n++) {
    iq[n * 2] = 128 + Math.round(40 * Math.cos(2 * Math.PI * 0.3 * n));
    iq[n * 2 + 1] = 128 + Math.round(40 * Math.sin(2 * Math.PI * 0.3 * n));
  }
  const d = s.push(iq)!.result!;
  expect(d.sampleRate).toBe(sampleRate);
  expect(d.seconds).toBe((s.targetFrames * SEARCH_FFT) / sampleRate);
  const peak = d.peak.indexOf(Math.max(...d.peak));
  expect(
    Math.abs(((peak - SEARCH_FFT / 2) * sampleRate) / SEARCH_FFT - 6000000)
  ).toBeLessThan(sampleRate / SEARCH_FFT);
});

import {expect, it} from "vitest";
import {SpeechResampler} from "./resampler";
import {tone, rms} from "./transcription.fixture";

it.each([8000, 16000, 24000, 44100, 48000, 96000])(
  "resamples %i Hz continuously with stable tone frequency and amplitude",
  (rate) => {
    const input = tone(rate, 1000);
    const r = new SpeechResampler(rate, 1);
    const out = r.process(input);
    expect(Math.abs(out.length - 16000)).toBeLessThan(2);
    expect(rms(out.subarray(1000))).toBeCloseTo(0.5 / Math.sqrt(2), 2);
    const crossings = out
      .subarray(1000)
      .reduce(
        (sum, v, i, a) => sum + Number(i > 0 && v >= 0 && a[i - 1]! < 0),
        0
      );
    expect((crossings / (out.length - 1000)) * 16000).toBeCloseTo(1000, -1);
    const chunked = new SpeechResampler(rate, 1);
    const parts: Float32Array[] = [];
    for (let i = 0; i < input.length; i += 137) {
      parts.push(chunked.process(input.slice(i, i + 137)));
    }
    expect(Float32Array.from(parts.flatMap((p) => Array.from(p)))).toEqual(out);
  }
);

it("attenuates frequencies that would alias into speech, and averages stereo", () => {
  const rejected = new SpeechResampler(48000, 1).process(tone(48000, 12000));
  expect(20 * Math.log10(rms(rejected.subarray(1000)) / 0.354)).toBeLessThan(
    -55
  );
  const stereo = Float32Array.from({length: 9600}, (_, i) =>
    i % 2 ? 0.5 : -0.5
  );
  expect(rms(new SpeechResampler(48000, 2).process(stereo))).toBe(0);
  expect(() =>
    new SpeechResampler(48000, 1).process(new Float32Array([NaN]))
  ).toThrow("non-finite");
});

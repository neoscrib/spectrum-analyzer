import {required} from "../required.ts";
import {expect, it} from "vitest";
import {openSync, readSync, closeSync, readFileSync, existsSync} from "node:fs";
import {join} from "node:path";
import {isList, isRecord, finite} from "../json";
import {meteorArtifacts, privateEnabled} from "./recorded-pass.fixture";
import {BiasEstimator, automaticBiasStep} from "./bias";

const rate = 240000;
const size = 65536;
const source = (
  kind: "qpsk" | "oqpsk" | "noise" | "tone",
  offset: number | ((seconds: number) => number)
) => {
  let phase = 0;
  let seed = 1234567;
  let sample = 0;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const symbols = Float32Array.from({length: 1000000}, () =>
    random() < 0.5 ? -0.03 : 0.03
  );
  return () => {
    const iq = new Float32Array(size * 2);
    for (let n = 0; n < size; n++, sample++) {
      const t = (sample * 72000) / rate;
      const si = Math.floor(t) * 2;
      const sq =
        Math.max(0, Math.floor(t - (kind === "oqpsk" ? 0.5 : 0))) * 2 + 1;
      let i = required(symbols[si % symbols.length]);
      let q = required(symbols[sq % symbols.length]);
      if (kind === "noise") {
        i = (random() + random() + random() + random() - 2) * 0.03;
        q = (random() + random() + random() + random() - 2) * 0.03;
      }
      if (kind === "tone") {
        i = 0.03;
        q = 0;
      }
      const c = Math.cos(phase);
      const s = Math.sin(phase);
      iq[2 * n] = i * c - q * s;
      iq[2 * n + 1] = i * s + q * c;
      const hz = typeof offset === "number" ? offset : offset(sample / rate);
      phase += (2 * Math.PI * hz) / rate;
      if (phase > Math.PI) {
        phase -= 2 * Math.PI;
      }
      if (phase < -Math.PI) {
        phase += 2 * Math.PI;
      }
    }
    return iq;
  };
};
it.each(["qpsk", "oqpsk"] as const)(
  "estimates %s offset independently of carrier lock and accounts for an already-applied bias",
  (kind) => {
    const est = new BiasEstimator(rate);
    const gen = source(kind, -607.3);
    for (let n = 0; n < 40; n++) {
      est.feed(gen(), -2000, ((n + 1) * size) / rate);
    }
    const result = est.snapshot((40 * size) / rate);
    expect(result.confidence).toBe("high");
    expect(result.hz).toBeCloseTo(-2607.3, 0);
    expect(result.accepted).toBeGreaterThanOrEqual(4);
    expect(result.fresh).toBe(true);
    expect(automaticBiasStep(result, 0, false)).toBe(-2607);
    expect(automaticBiasStep(result, -2000, true)).toBe(-2100);
    expect(automaticBiasStep({...result, fresh: false}, 0, false)).toBeNull();
    expect(est.snapshot(100).fresh).toBe(false);
  },
  20000
);
it.each(["noise", "tone"] as const)(
  "does not propose bias corrections from %s",
  (kind) => {
    const est = new BiasEstimator(rate);
    const gen = source(kind, 2500);
    for (let n = 0; n < 40; n++) {
      est.feed(gen(), 0, ((n + 1) * size) / rate);
    }
    const result = est.snapshot((40 * size) / rate);
    expect(result.confidence).not.toBe("high");
    expect(result.hz).toBeNull();
    expect(automaticBiasStep(result, 0, false)).toBeNull();
  },
  20000
);
it.each(["qpsk", "oqpsk"] as const)(
  "continues correcting slow %s oscillator drift after acquisition, holds through a fade, and resumes",
  (kind) => {
    const est = new BiasEstimator(rate);
    const bias = (seconds: number) => -2607 + 3 * seconds;
    let applied = 0;
    const gen = source(kind, (seconds) => bias(seconds) - applied);
    const noise = source("noise", 0);
    const corrections: {seconds: number; hz: number}[] = [];
    let lastWindows = 0;
    const windowIncrements: number[] = [];
    const steps: number[] = [];
    let endOfFade;
    let held = 0;
    // Forty-nine seconds of RF: acquire, drift, fade for six seconds, reacquire.
    for (let n = 0; n < 180; n++) {
      const seconds = ((n + 1) * size) / rate;
      const faded = n >= 100 && n < 122;
      // Advance the modulated source through the fade so its oscillator clock
      // stays aligned with RF time when reception returns.
      const iq = gen();
      if (n === 100) {
        held = applied;
      }
      if (est.feed(faded ? noise() : iq, applied, seconds)) {
        const estimate = est.snapshot(seconds);
        windowIncrements.push(estimate.windows - lastWindows);
        lastWindows = estimate.windows;
        const next = automaticBiasStep(estimate, applied, seconds > 10);
        if (next !== null) {
          if (seconds > 10) {
            steps.push(Math.abs(next - applied));
          }
          corrections.push({seconds, hz: next});
          applied = next;
        }
      }
      if (n === 121) {
        endOfFade = {applied, fresh: est.snapshot(seconds).fresh};
      }
    }
    expect(endOfFade).toEqual({applied: held, fresh: false});
    expect(Math.min(...windowIncrements)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThanOrEqual(100);
    expect(corrections.length).toBeGreaterThanOrEqual(4);
    expect(
      Math.abs(
        required(corrections[0]).hz - bias(required(corrections[0]).seconds)
      )
    ).toBeLessThan(20);
    expect(corrections.some((c) => c.seconds > 35)).toBe(true);
    expect(Math.abs(applied - bias((180 * size) / rate))).toBeLessThan(35);
    expect(est.snapshot((180 * size) / rate).fresh).toBe(true);
    expect(lastWindows).toBeGreaterThan(18);
  },
  20000
);
const sweep = join(meteorArtifacts, "nov20-sweep");
const cache = join(sweep, "baseband.cf32");
it.skipIf(!privateEnabled || !existsSync(cache))(
  "finds the real recording's -2607 Hz bias from independent spectral windows",
  () => {
    const rows: unknown = JSON.parse(
      readFileSync(join(sweep, "predictions.json"), "utf8")
    );
    if (!isList(rows) || rows.length < 2) {
      throw Error("Missing Doppler predictions.");
    }
    const predictions = rows.map((row) => {
      if (!isRecord(row) || !finite(row.seconds) || !finite(row.dopplerHz)) {
        throw Error("Invalid Doppler prediction.");
      }
      return {seconds: row.seconds, dopplerHz: row.dopplerHz};
    });
    const shift = (time: number) => {
      const a = Math.min(predictions.length - 2, Math.floor(time));
      const p = required(predictions.at(a));
      const q = required(predictions.at(a + 1));
      return (
        p.dopplerHz +
        ((q.dopplerHz - p.dopplerHz) * (time - p.seconds)) /
          (q.seconds - p.seconds)
      );
    };
    const est = new BiasEstimator(rate);
    const fd = openSync(cache, "r");
    const bytes = Buffer.alloc(32768 * 16 * 8);
    const observations = [];
    try {
      for (let time = 0; time < 478; time += 7.5) {
        const count = readSync(
          fd,
          bytes,
          0,
          bytes.length,
          Math.floor(time * rate) * 8
        );
        const iq = new Float32Array(count / 4);
        let phase = 0;
        for (let sample = 0; sample < iq.length / 2; sample++) {
          const i = bytes.readFloatLE(sample * 8);
          const q = bytes.readFloatLE(sample * 8 + 4);
          const c = Math.cos(phase);
          const s = Math.sin(phase);
          iq[sample * 2] = i * c - q * s;
          iq[sample * 2 + 1] = i * s + q * c;
          phase -= (2 * Math.PI * shift(time + sample / rate)) / rate;
        }
        est.resetWindow();
        est.feed(iq, 0, time + iq.length / 2 / rate);
        const r = est.snapshot(time + iq.length / 2 / rate);
        if (r.hz !== null) {
          observations.push(r);
        }
      }
    } finally {
      closeSync(fd);
    }
    const r = est.snapshot(480);
    console.log("Independent real bias estimation:", r);
    expect(r.accepted).toBeGreaterThan(3);
    expect(r.confidence).toBe("high");
    expect(Math.abs(r.hz! + 2607.2765)).toBeLessThan(30);
  },
  60000
);
it("holds a previous good correction immediately when the next window becomes noise", () => {
  const est = new BiasEstimator(rate);
  const modulated = source("qpsk", -2607);
  const noise = source("noise", 0);
  for (let n = 0; n < 32; n++) {
    est.feed(modulated(), 0, ((n + 1) * size) / rate);
  }
  expect(est.snapshot((32 * size) / rate).confidence).toBe("high");
  for (let n = 32; n < 43; n++) {
    est.feed(noise(), 0, ((n + 1) * size) / rate);
  }
  const result = est.snapshot((43 * size) / rate);
  expect(result.hz).not.toBeNull();
  expect(result.fresh).toBe(false);
  expect(automaticBiasStep(result, 0, false)).toBeNull();
});

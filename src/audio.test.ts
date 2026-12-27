import { readFileSync } from "node:fs";
import vm from "node:vm";
import { expect, it } from "vitest";

function player(rate: number) {
  let Class: any;
  class AudioWorkletProcessor {
    issues: unknown[] = [];
    port = {
      onmessage: (_event: any) => {},
      postMessage: (issue: unknown) => this.issues.push(issue),
    };
  }
  const context = vm.createContext({
    AudioWorkletProcessor,
    Float32Array,
    Math,
    sampleRate: rate,
    registerProcessor: (_name: string, type: any) => {
      Class = type;
    },
  });
  vm.runInContext(readFileSync("public/audio-worklet.js", "utf8"), context);
  return new Class();
}

it("resamples independent stereo tones to 44.1 kHz without swapping or mixing channels", () => {
  const p = player(44100);
  const input = Float32Array.from({ length: 19200 }, (_, n) =>
    Math.sin((2 * Math.PI * (n % 2 ? 2000 : 1000) * Math.floor(n / 2)) / 48000),
  );
  p.port.onmessage({ data: input });
  const output = new Float32Array(4410);
  const right = new Float32Array(4410);
  p.process([], [[output, right]]);
  let re = 0,
    im = 0;
  for (let n = 0; n < output.length; n++) {
    re += output[n] * Math.cos((2 * Math.PI * 1000 * n) / 44100);
    im += output[n] * Math.sin((2 * Math.PI * 1000 * n) / 44100);
  }
  expect((2 * Math.hypot(re, im)) / output.length).toBeGreaterThan(0.99);
  expect(p.count).toBeCloseTo(4800, -1);
  let rightRe = 0,
    rightIm = 0,
    leakRe = 0,
    leakIm = 0;
  for (let n = 0; n < right.length; n++) {
    rightRe += right[n] * Math.cos((2 * Math.PI * 2000 * n) / 44100);
    rightIm += right[n] * Math.sin((2 * Math.PI * 2000 * n) / 44100);
    leakRe += right[n] * Math.cos((2 * Math.PI * 1000 * n) / 44100);
    leakIm += right[n] * Math.sin((2 * Math.PI * 1000 * n) / 44100);
  }
  expect((2 * Math.hypot(rightRe, rightIm)) / right.length).toBeGreaterThan(
    0.99,
  );
  expect((2 * Math.hypot(leakRe, leakIm)) / right.length).toBeLessThan(0.001);
});

it("clears buffered audio and bounds latency after a background-tab backlog", () => {
  const p = player(48000);
  p.port.onmessage({ data: new Float32Array(20000).fill(0.5) });
  p.port.onmessage({ data: new Float32Array(8000).fill(0.25) });
  expect(p.count).toBe(4000);
  p.port.onmessage({ data: "clear" });
  expect(p.count).toBe(0);
  const output = new Float32Array(128).fill(1);
  const right = new Float32Array(128).fill(1);
  p.process([], [[output, right]]);
  expect(output.every((v) => v === 0)).toBe(true);
  expect(right.every((v) => v === 0)).toBe(true);
});

function call(
  p: any,
  id: number,
  start: number,
  frames: number,
  hz: number,
  level = 0.2,
  captureFrame = start + 9600, // Phase I LDU plus 20 ms to the end of the IQ block.
) {
  const samples = Float32Array.from(
    { length: frames * 2 },
    (_, n) =>
      level *
      Math.sin((2 * Math.PI * hz * (start + Math.floor(n / 2))) / 48000),
  );
  p.port.onmessage({
    data: {
      type: "p25-audio",
      id,
      talkgroup: id,
      startFrame: start,
      captureFrame,
      samples,
    },
  });
}
function render(p: any, frames: number) {
  const left = new Float32Array(frames),
    right = new Float32Array(frames);
  p.process([], [[left, right]]);
  return [left, right];
}
function amplitude(samples: Float32Array, hz: number, rate = 48000) {
  let re = 0,
    im = 0;
  for (let n = 0; n < samples.length; n++) {
    re += samples[n] * Math.cos((2 * Math.PI * hz * n) / rate);
    im += samples[n] * Math.sin((2 * Math.PI * hz * n) / rate);
  }
  return (2 * Math.hypot(re, im)) / samples.length;
}
it.each([48000, 44100])(
  "mixes overlapping calls on the same timeline at %i Hz and ends each independently",
  (rate) => {
    const p = player(rate);
    call(p, 1, 0, 4800, 1000);
    call(p, 2, 0, 9600, 2000);
    render(p, Math.round(rate * 0.12)); // shared prebuffer
    const [both] = render(p, Math.round(rate * 0.1));
    expect(amplitude(both, 1000, rate)).toBeCloseTo(0.2, 2);
    expect(amplitude(both, 2000, rate)).toBeCloseTo(0.2, 2);
    const [second] = render(p, Math.round(rate * 0.1));
    expect(amplitude(second, 1000, rate)).toBeLessThan(0.001);
    expect(amplitude(second, 2000, rate)).toBeCloseTo(0.2, 2);
    expect(render(p, 512)[0].every((v) => Math.abs(v) < 0.001)).toBe(true);
  },
);
it("keeps a missing audio interval silent instead of concatenating the next LDU", () => {
  const p = player(48000);
  call(p, 1, 0, 4800, 1000);
  render(p, 5760 + 4800);
  call(p, 1, 9600, 4800, 1000);
  expect(p.issues).toEqual([
    {
      type: "p25-timing",
      kind: "gap",
      time: 0.4,
      milliseconds: 100,
      talkgroup: 1,
    },
  ]);
  expect(render(p, 4800)[0].every((v) => v === 0)).toBe(true);
  expect(amplitude(render(p, 4800)[0], 1000)).toBeCloseTo(0.2, 2);
});
it("applies live mute, solo, gain, pan and listen policy without replaying buffered calls", () => {
  const p = player(48000);
  call(p, 1, 0, 8640, 1000);
  call(p, 2, 0, 8640, 2000);
  const mix = { muted: [], solo: 1, gains: { 1: 0.5 }, pans: { 1: -1 } };
  p.port.onmessage({ data: { type: "p25-mix", mix } });
  render(p, 5760 + 480);
  const [l, r] = render(p, 2400);
  expect(amplitude(l, 1000)).toBeCloseTo(0.1, 2);
  expect(amplitude(l, 2000)).toBeLessThan(0.001);
  expect(r.every((v) => v === 0)).toBe(true);
  const before = p.mixer.position();
  p.port.onmessage({
    data: {
      type: "p25-mix",
      mix: { muted: [1], solo: null, gains: {}, pans: { 2: 1 } },
    },
  });
  render(p, 2400);
  call(p, 1, 8640, 8640, 1000);
  call(p, 2, 8640, 8640, 2000);
  const [muted, audible] = render(p, 2400);
  expect(amplitude(muted, 1000)).toBeLessThan(0.001);
  expect(amplitude(audible, 2000)).toBeCloseTo(0.2, 2);
  expect(p.mixer.position()).toBe(before + 4800);
  const enabled = new Uint8Array(65536);
  p.port.onmessage({ data: { type: "p25-policy", enabled } });
  render(p, 2400);
  expect(amplitude(render(p, 2400)[1], 2000)).toBeLessThan(0.001);
});
it("limits summed peaks, bounds stream memory and discards accumulated latency", () => {
  const p = player(48000);
  for (let id = 1; id <= 8; id++) call(p, id, 0, 9600, 1000, 0.9);
  const [l, r] = render(p, 10000);
  expect(Math.max(...l.map(Math.abs), ...r.map(Math.abs))).toBeLessThanOrEqual(
    0.950001,
  );
  // Simulate a producer backlog: newer sample times replace excessive latency.
  for (let n = 1; n < 20; n++) call(p, n, n * 8640, 8640, 1000);
  expect(
    Math.max(...[...p.mixer.streams.values()].map((s: any) => s.end)) -
      p.mixer.position(),
  ).toBeLessThanOrEqual(24000);
  expect(p.issues.some((e: { kind: string }) => e.kind === "backlog")).toBe(
    true,
  );
  expect(p.mixer.streams.size).toBeLessThanOrEqual(16);
  p.port.onmessage({ data: "clear" });
  expect(p.mixer.streams.size).toBe(0);
  expect(render(p, 128)[0].every((v) => v === 0)).toBe(true);
});

// Shared CI runners can take over 5 s to simulate 30 s. Measure latency in frames.
it("runs four concurrent streams for thirty seconds without growing playback latency", () => {
  const p = player(48000);
  const packets = 167; // 30.06 RF seconds, including the shared prebuffer.
  for (let n = 0; n < packets; n++) {
    for (let id = 1; id <= 4; id++) call(p, id, n * 8640, 8640, id * 1000, 0.1);
    expect(
      Math.max(...[...p.mixer.streams.values()].map((s: any) => s.end)) -
        p.mixer.position(),
    ).toBe(14400);
    for (let frame = 0; frame < 8640; frame += 128)
      render(p, Math.min(128, 8640 - frame));
  }
  expect(p.mixer.position()).toBe(packets * 8640 - 5760);
  expect(p.mixer.streams.size).toBe(4);
}, 15000);

// Each source frame has a nonzero marker. Check for both lost and repeated
// samples on the real worklet timeline, independent of the vocoder waveform.
function packet(
  p: any,
  id: number,
  start: number,
  captureFrame: number,
  length = 8640,
  concealedFrames = 0,
) {
  p.port.onmessage({
    data: {
      type: "p25-audio",
      id,
      talkgroup: id,
      startFrame: start,
      captureFrame,
      concealedFrames,
      samples: new Float32Array(length * 2).fill(0.125),
    },
  });
}

it.each([48000, 44100])(
  "starts a new call after 75 minutes of idle clock drift at %i Hz",
  (rate) => {
    const p = player(rate);
    packet(p, 1, 0, 9600);
    render(p, rate);
    // Audio hardware advanced 100 ms further than the receiver during silence.
    p.mixer.clock += Math.round(rate * (4499 + 0.1));
    const start = 4500 * 48000;
    packet(p, 2, start, start + 9600);
    render(p, rate * 0.12);
    for (let i = 1; i <= 10; i++) {
      const [pcm] = render(p, rate * 0.18);
      expect(pcm.every((v) => v > 0)).toBe(true);
      packet(p, 2, start + i * 8640, start + i * 8640 + 9600);
    }
    expect(p.issues).toEqual([]);
  },
);

it("absorbs repeated 95 ms delivery delays and USB block jitter without losing speech", () => {
  const p = player(48000);
  const count = 15;
  let played = 0;
  for (let i = 0; i < count; i++) {
    // Each packet becomes available at the end of a 65,536-sample IQ block.
    const capture = (Math.ceil(((i + 1) * 8640 * 50) / 65536) * 65536) / 50;
    const arrival = Math.round(capture) + (i % 5 === 3 ? 95 * 48 : 0);
    played += render(p, arrival - p.mixer.clock)[0].filter(Boolean).length;
    packet(p, 1, i * 8640, Math.round(capture));
  }
  played += render(p, 24000)[0].filter(Boolean).length;
  expect(p.issues).toEqual([]);
  expect(played).toBe(count * 8640);
});

it("recovers once from sustained late delivery without replaying the previous packet", () => {
  const p = player(48000);
  packet(p, 1, 0, 9600);
  // Delivery slips 155 ms. The first packet runs out 35 ms before the next.
  const [first] = render(p, 8640 + 155 * 48);
  expect(first.filter(Boolean).length).toBe(8640);
  packet(p, 1, 8640, 8640 + 9600);
  expect(render(p, 60 * 48)[0].every((v) => v === 0)).toBe(true);
  for (let i = 2; i <= 10; i++) {
    expect(render(p, 8640)[0].every((v) => v > 0)).toBe(true);
    packet(p, 1, i * 8640, i * 8640 + 9600);
  }
  expect(p.issues).toEqual([
    {
      type: "p25-timing",
      kind: "late",
      time: 0.38,
      milliseconds: 35,
      talkgroup: 1,
    },
  ]);
});

it("aligns Phase II bursts with Phase I even when the shorter bursts arrive first", () => {
  const p = player(48000);
  // Simultaneous calls with very different decode latencies. Both start at t=0.
  call(p, 2, 0, 3840, 2000, 0.2, 48 * 60);
  render(p, 48 * 80);
  call(p, 2, 3840, 3840, 2000, 0.2, 48 * 140);
  render(p, 48 * 60);
  call(p, 1, 0, 8640, 1000);
  render(p, 48 * 120);
  const [both] = render(p, 48 * 160);
  expect(amplitude(both, 1000)).toBeCloseTo(0.2, 2);
  expect(amplitude(both, 2000)).toBeCloseTo(0.2, 2);
  expect(p.issues).toEqual([]);
});

it("reports concealed Phase I frames separately from missing packets", () => {
  const p = player(48000);
  packet(p, 7, 0, 9600, 8640, 4);
  render(p, 5760);
  packet(p, 7, 8640, 18240);
  expect(render(p, 17280)[0].every((v) => v > 0)).toBe(true);
  expect(p.issues).toEqual([
    {
      type: "p25-timing",
      kind: "concealment",
      time: 0.2,
      milliseconds: 80,
      talkgroup: 7,
    },
  ]);
});

it("keeps overlapping talkgroups synchronized through a late arrival and ignores stale packets", () => {
  const p = player(48000);
  // A second voice is already buffered when the first one arrives late.
  packet(p, 1, 0, 9600);
  packet(p, 2, 0, 9600);
  render(p, 8640);
  packet(p, 2, 8640, 8640 + 9600);
  render(p, 155 * 48);
  packet(p, 1, 8640, 8640 + 9600);
  packet(p, 3, 0, 9600);
  expect(p.mixer.streams.has(3)).toBe(false);
  expect(render(p, 60 * 48)[0].every((v) => v === 0)).toBe(true);
  // 35 ms of the second stream has already played. It cannot be replayed.
  expect(render(p, 35 * 48)[0].every((v) => v === 0.125)).toBe(true);
  expect(render(p, 145 * 48)[0].every((v) => v === 0.25)).toBe(true);
  expect(p.issues).toHaveLength(1);
});

it("mixes DMR slots independently of P25 policy and respects 24-bit group and individual rules", () => {
  const p = player(48000);
  const send = (data: object) => p.port.onmessage({ data });
  send({ type: "p25-policy", enabled: new Uint8Array(65536) });
  const config = {
    mix: {
      muted: [] as number[],
      solo: null,
      gains: {},
      pans: { 1: -1, 2: 1 },
    },
    defaultListen: false,
    listen: { 70001: true },
    privateCalls: true,
  };
  send({ type: "dmr-controls", controls: config });
  for (let slot = 1; slot <= 2; slot++) {
    send({
      type: "dmr-audio",
      id: slot,
      talkgroup: 70001,
      dmrSlot: slot,
      group: slot === 1,
      startFrame: 0,
      captureFrame: 4800,
      samples: new Float32Array(48000).fill(0.2),
    });
  }
  render(p, 15360);
  const levels = () =>
    render(p, 3600).map((ch) => Number(ch.at(-1)!.toFixed(2)));
  expect(levels()).toEqual([0.2, 0.2]);
  send({ type: "dmr-controls", controls: { ...config, privateCalls: false } });
  expect(levels()).toEqual([0.2, 0]);
  send({
    type: "dmr-controls",
    controls: { ...config, listen: { 70001: false } },
  });
  expect(levels()).toEqual([0, 0.2]);
  send({
    type: "dmr-controls",
    controls: {
      ...config,
      mix: { ...config.mix, muted: [2], gains: { 1: 0.5 } },
    },
  });
  expect(levels()).toEqual([0.1, 0]);
  expect(p.issues).toEqual([]);
});

import {expect, it} from "vitest";
import {player, call, render, amplitude, packet} from "./audio.fixture";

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
  }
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
      talkgroup: 1
    }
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
      talkgroup: 7
    }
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

import {expect, it} from "vitest";
import {decodeExample} from "../test/decoder";
import {defaults} from "../model";
import {testSettings} from "../test-settings";
import {createTestSource} from "./test-source";
import {nxdnPlugin} from "./nxdn-plugin";
import type {DecoderEvent} from "../types";

const lastBatch = (events: DecoderEvent[]) => {
  const last = events.at(-1);
  if (last?.type !== "telemetry" || last.protocol !== "nxdn") {
    throw Error("Missing final batch");
  }
  return last.batch;
};
it("demodulates test IQ, plays distinct clear tones and withholds private voice", async () => {
  const events = await decodeExample("nxdn", 160);
  expect(events.some((e) => e.type === "speech-audio")).toBe(false);
  const batch = lastBatch(events);
  expect(batch.calls.map((c) => [c.Source, c.Target, c.bursts, c.End])).toEqual(
    [
      [1003, 99, 0, true],
      [1002, 42, 14, true],
      [1001, 42, 14, true]
    ]
  );
  expect(batch.calls[0]?.Suppression).toBe("privacy");
  const audio = events.filter((e) => e.type === "audio");
  expect(audio).toHaveLength(28);
  expect(
    audio.every(
      (a) =>
        a.samples.length === 7680 &&
        a.nxdn?.talkgroup === 42 &&
        a.nxdn.concealedFrames === 0
    )
  ).toBe(true);
  const crossings = audio.map(
    ({samples}) =>
      samples.filter(
        (x, i) => i % 2 === 0 && x > 0 && (samples.at(i - 2) ?? 0) <= 0
      ).length
  );
  expect(crossings[3]).toBeCloseTo(80, -1);
  expect(crossings[21]).toBeCloseTo(120, -1);
  expect(
    (audio[1]?.nxdn?.startFrame ?? 0) - (audio[0]?.nxdn?.startFrame ?? 0)
  ).toBe(3840);
});

it.each([0, 12])(
  "respects RAN %i at nonuniform block boundaries in muted fast replay",
  async (ran) => {
    const settings = testSettings({
      ...defaults,
      decoder: "nxdn",
      acceleration: "cpu",
      nxdn: {channels: [438600000], ran}
    });
    const plugin = await nxdnPlugin(settings, {
      format: "cu8",
      sampleRate: 2400000,
      replay: {
        fast: true,
        startSeconds: 0,
        durationSeconds: null,
        frequencyOffsetHz: 0,
        autoBias: false
      }
    });
    plugin.setSpeechEnabled?.(true);
    const source = await createTestSource("nxdn");
    try {
      let first = 0;
      for (let i = 0; i < 22; i++) {
        const count = 30001 + i * 477;
        const iq = source.process(settings.center, count);
        const events = plugin.process(iq, first);
        expect(
          events.some((e) => e.type === "audio" || e.type === "speech-audio")
        ).toBe(false);
        first += count;
      }
      const batch = lastBatch(plugin.finish?.() ?? []);
      expect(batch.frames).toBeGreaterThan(1);
      expect(batch.filtered).toBe(ran === 0 ? batch.frames : 0);
      expect(batch.calls).toHaveLength(ran === 0 ? 0 : 1);
      expect(batch.channels).toEqual([438500000, 438600000]);
    } finally {
      source.dispose?.();
      plugin.dispose();
    }
  }
);

it("keeps two simultaneous traffic channels independent on a shared RF clock", async () => {
  const settings = testSettings({
    ...defaults,
    decoder: "nxdn",
    acceleration: "cpu",
    nxdn: {channels: [438512500], ran: null}
  });
  const plugin = await nxdnPlugin(settings);
  plugin.setSpeechEnabled?.(true);
  const one = await createTestSource("nxdn", 6);
  const two = await createTestSource("nxdn", 7);
  const events: DecoderEvent[] = [];
  try {
    // Use different RANs with the same talkgroup and radio identifiers.
    for (let i = 0; i < 21; i++) {
      const a = one.process(settings.center);
      const b = two.process(settings.center - 12500);
      const iq = a.map((sample, index) =>
        Math.round((sample + (b.at(index) ?? 128)) / 2)
      );
      events.push(...plugin.process(iq, 2400000 + i * 65536));
    }
    events.push(...(plugin.finish?.() ?? []));
    const batch = lastBatch(events);
    expect(batch.codes).toEqual([6, 7]);
    expect(batch.calls).toHaveLength(2);
    expect(batch.calls.map((c) => c.frequency).sort((a, b) => a - b)).toEqual([
      438500000, 438512500
    ]);
    const audio = events.filter((e) => e.type === "audio");
    const first = audio.filter((e) => e.nxdn?.frequency === 438500000);
    const second = audio.filter((e) => e.nxdn?.frequency === 438512500);
    const speech = events.filter((e) => e.type === "speech-audio");
    expect(speech).toHaveLength(audio.length);
    expect(new Set(speech.map((e) => e.streamId)).size).toBe(2);
    expect(new Set(speech.map((e) => e.receiver.id))).toEqual(
      new Set(["nxdn:6:tg:42", "nxdn:7:tg:42"])
    );
    for (const [i, e] of speech.entries()) {
      const playback = audio.at(i);
      expect(e).toMatchObject({
        sampleRate: 8000,
        channels: 1,
        gate: true,
        receiver: {frequencyHz: playback?.nxdn?.frequency, sourceRadioId: 1001}
      });
      expect(e.samples).toHaveLength(640);
      expect(e.samples.buffer).not.toBe(playback?.samples.buffer);
      expect(e.startSeconds * 48000).toBeCloseTo(
        playback?.nxdn?.startFrame ?? -1
      );
    }
    expect(first.length).toBeGreaterThan(2);
    expect(second).toHaveLength(first.length);
    expect(first[0]?.nxdn?.startFrame).toBeGreaterThan(48000);
    expect(first[0]?.nxdn?.id).not.toBe(second[0]?.nxdn?.id);
    expect(first[0]?.nxdn?.dmrSlot).not.toBe(second[0]?.nxdn?.dmrSlot);
    expect(
      Math.abs(
        (first[0]?.nxdn?.startFrame ?? 0) - (second[0]?.nxdn?.startFrame ?? 0)
      )
    ).toBeLessThan(5);
  } finally {
    one.dispose?.();
    two.dispose?.();
    plugin.dispose();
  }
});

it("only taps clear voice when enabled and splits talkers within a talkgroup", async () => {
  const settings = testSettings({
    ...defaults,
    decoder: "nxdn",
    acceleration: "cpu"
  });
  const plugin = await nxdnPlugin(settings);
  const signal = await createTestSource("nxdn");
  const events: DecoderEvent[] = [];
  try {
    plugin.setSpeechEnabled?.(true);
    for (let i = 0; i < 200; i++) {
      if (i === 162) {
        plugin.setSpeechEnabled?.(false);
      }
      events.push(
        ...plugin.process(signal.process(settings.center), 65536 * i)
      );
    }
    const speech = events.filter((e) => e.type === "speech-audio");
    expect(speech).toHaveLength(28);
    expect(new Set(speech.map((e) => e.receiver.sourceRadioId))).toEqual(
      new Set([1001, 1002])
    );
    expect(new Set(speech.map((e) => e.streamId)).size).toBe(2);
    expect(speech.every((e) => e.receiver.id === "nxdn:12:tg:42")).toBe(true);
    expect(events.filter((e) => e.type === "audio").length).toBeGreaterThan(
      speech.length
    );
  } finally {
    signal.dispose?.();
    plugin.dispose();
  }
});

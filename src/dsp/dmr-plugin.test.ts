import {it, expect} from "vitest";
import {decodeExample} from "../test/decoder";
import {defaults} from "../model";
import {DmrSignal} from "../dmr/fixtures";
import type {DecoderEvent} from "../types";
import {dmrPlugin} from "./dmr-plugin";

it("passes the generated signal through the DMR channel filter and event decoder", async () => {
  const events = await decodeExample("dmr", 16);
  expect(
    events.some(
      (e) =>
        e.type === "telemetry" &&
        e.protocol === "dmr" &&
        e.batch.events.length > 0
    )
  ).toBe(true);
});

it("separates simultaneous calls with identical IDs and slots on two independent carriers", async () => {
  const settings = {
    ...defaults,
    decoder: "dmr" as const,
    acceleration: "cpu" as const,
    center: 438400000,
    channel: 438500000,
    bandwidth: 12500,
    dmr: {...defaults.dmr, channels: [438800000, 445500000]}
  };
  const plugin = await dmrPlugin(settings);
  const first = new DmrSignal();
  const second = new DmrSignal();
  const events: DecoderEvent[] = [];
  let sample = 0;
  try {
    for (let i = 0; i < 32; i++) {
      const size = i % 2 ? 48013 : 65536;
      const a = first.process(settings.center, size);
      const b = second.process(settings.center, size, 438800000);
      const iq = a.map((v, index) =>
        Math.round((v + (b.at(index) ?? 128)) / 2)
      );
      events.push(...plugin.process(iq, sample));
      sample += size;
    }
    events.push(...(plugin.finish?.() ?? []));
    const last = events.at(-1);
    if (last?.type !== "telemetry" || last.protocol !== "dmr") {
      throw Error("Missing DMR telemetry");
    }
    const batch = last.batch;
    expect(batch.monitoredHz).toEqual([438500000, 438800000]);
    expect(batch.capacity?.following).toBe(false);
    expect(new Set(batch.events.map((e) => e.Frequency))).toEqual(
      new Set(batch.monitoredHz)
    );
    const chunks = events.flatMap((e) =>
      e.type === "audio" && e.dmr ? [e.dmr] : []
    );
    expect(new Set(chunks.map((c) => c.dmrSlot))).toEqual(
      new Set([1, 2, 3, 4])
    );
    expect(new Set(chunks.map((c) => c.id))).toHaveLength(4);
    for (const slot of [1, 2]) {
      const a = chunks.find((c) => c.dmrSlot === slot);
      const b = chunks.find((c) => c.dmrSlot === slot + 2);
      expect(a?.frequency).toBe(438500000);
      expect(b?.frequency).toBe(438800000);
      expect(a?.talkgroup).toBe(b?.talkgroup);
      expect(a?.startFrame).toBe(b?.startFrame);
    }
  } finally {
    plugin.dispose();
  }
});

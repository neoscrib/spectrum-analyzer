import {describe, expect, it, vi} from "vitest";
import {sourceDefaults} from "../sources/model";
import {
  proposals,
  runSurvey,
  scanWindows,
  SiteSurvey,
  type ScanWindow,
  type Progress,
  type ScanReport
} from "./discovery";
import type {DmrEvent} from "./model";

const radio = sourceDefaults("rtl");
const rest = 461175000;
const traffic = 461975000;
const far = 468562500;
const group = {LSN: 7, Group: true, Target: 42};
function beacon(at: number, active = true, LSN = 1): DmrEvent {
  return {
    At: at,
    Slot: 1,
    Color: 3,
    Burst: "CSBK",
    State: "burst",
    Errors: 0,
    SyncDistance: 0,
    Control: {
      Kind: "Site status",
      Rest: LSN,
      Activity: active ? [group] : []
    }
  };
}
function call(at: number, id = 1): DmrEvent {
  return {
    ...beacon(at),
    Burst: "Voice B",
    Control: {Kind: "Voice grant", Rest: 1},
    Voice: {
      ID: id,
      Source: 1001,
      Group: true,
      Target: 42,
      Lane: 1,
      Emergency: false,
      End: false
    }
  };
}
function result(rx: SiteSurvey) {
  return proposals(rx.snapshot());
}

describe("Capacity Plus discovery", () => {
  it("plans sorted deduplicated dwells in the available passband and only on tunable ranges", () => {
    const w = scanWindows("461.975, 461.1750 MHz\n461.975;468.5625", radio);
    expect(w.map((s) => s.frequencies)).toEqual([[rest, traffic], [far]]);
    for (const s of w) {
      for (const f of s.frequencies) {
        expect(Math.abs(s.center - f) + 6250).toBeLessThanOrEqual(1200000);
      }
    }
    expect(
      scanWindows("461.175 461.975", {...radio, usableBandwidthHz: 800000})
    ).toHaveLength(2);
    expect(
      scanWindows("461.175 461.975", {
        ...radio,
        frequencyRanges: [
          [rest, rest + 2000],
          [traffic, traffic + 2000]
        ]
      })
    ).toHaveLength(2);
    expect(
      scanWindows(
        Array.from({length: 9}, (_, i) => String(461 + i / 10)).join(","),
        radio
      ).map((w) => w.frequencies.length)
    ).toEqual([8, 1]);
    for (const bad of [
      "",
      "461.5 with text",
      "461.1234567",
      "-461",
      "1.0",
      "2000"
    ]) {
      expect(() => scanWindows(bad, radio)).toThrow(/downlinks|tuning range/i);
    }
    expect(() => scanWindows("461.5", {...radio, canControl: false})).toThrow(
      /tunable receiver/i
    );
  });

  it("uses both arrival orders, counts a call once and derives the RF mapping from logical slots", () => {
    const rx = new SiteSurvey();
    rx.receive(beacon(1), rest);
    for (let n = 0; n < 10; n++) {
      rx.receive(call(1 + n * 0.06), traffic);
      rx.receive(beacon(1.02 + n * 0.06), rest);
    }
    expect(result(rx)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          hz: traffic,
          color: 3,
          number: 4,
          matches: 1,
          confidence: "Medium",
          lastGroup: 42,
          lastLSN: 7
        }),
        expect.objectContaining({
          hz: rest,
          color: 3,
          number: 1,
          matches: 0,
          confidence: "Low",
          corroborated: 10
        })
      ])
    );
    rx.receive(call(5, 2), traffic);
    rx.receive(beacon(5.1), rest);
    expect(result(rx).find((x) => x.hz === traffic)).toMatchObject({
      number: 4,
      matches: 2,
      confidence: "High"
    });
  });

  it("doesn't promote grants, headers, idle reports, or a nearby site's unrelated traffic into confirmed calls", () => {
    const rx = new SiteSurvey();
    rx.receive(beacon(0, false, 5), rest);
    expect(result(rx)).toEqual([]);
    rx.receive(beacon(0.2, false, 5), rest);
    rx.receive(call(1), traffic);
    expect(result(rx)).toMatchObject([
      {number: 3, hz: rest, confidence: "Low"}
    ]);
    for (const event of [
      {...call(1), State: "rejected"},
      {...call(1), Color: 2},
      {...call(1), Slot: 0},
      {...call(1), Slot: 2},
      {...call(1), Burst: "Voice LC Header"},
      call(2.1),
      {...call(1), Control: {...call(1).Control!, Rest: 5}},
      {...call(1), Voice: {...call(1).Voice!, Group: false}},
      {...call(1), Voice: {...call(1).Voice!, End: true}}
    ]) {
      const mismatch = new SiteSurvey();
      mismatch.receive(beacon(1), rest);
      mismatch.receive(event, traffic);
      expect(result(mismatch)).toEqual([]);
    }
  });

  it("requires an unambiguous group assignment and flags contradictory sites and carriers", () => {
    for (const activity of [
      [group, {...group, LSN: 9}],
      [{...group, Group: false}],
      [{...group, Target: 7}]
    ]) {
      const rx = new SiteSurvey();
      const b = beacon(1);
      b.Control!.Activity = activity;
      rx.receive(b, rest);
      rx.receive(call(1.1), traffic);
      expect(result(rx)).toEqual([]);
    }
    const rx = new SiteSurvey();
    rx.receive(beacon(1), rest);
    rx.receive(call(1.1), traffic);
    rx.receive(call(1.2), traffic + 50000);
    expect(result(rx).map((r) => r.confidence)).toEqual([
      "Conflict",
      "Conflict"
    ]);
    const other = new SiteSurvey();
    for (const Site of [1, 2]) {
      other.receive(
        {...beacon(1), Control: {...beacon(1).Control!, Site}},
        rest
      );
    }
    other.receive(call(1.2), traffic);
    expect(result(other)).toMatchObject([{confidence: "Conflict"}]);
  });

  it("keeps each window independent and restores once after full and partial scans", async () => {
    const windows = scanWindows("461.175 468.5625", radio);
    for (const cancel of [false, true]) {
      const control = new AbortController();
      const restore = vi.fn<() => Promise<void>>(async () => {});
      const tune = vi.fn<(window: ScanWindow) => Promise<void>>(async () => {});
      const publish = vi.fn<(progress: Progress) => void>();
      let emit!: (report: ScanReport) => void;
      const run = runSurvey(
        (fn) => {
          emit = fn;
          return {tune, restore};
        },
        windows,
        10,
        control.signal,
        publish
      );
      await Promise.resolve();
      const rx = new SiteSurvey();
      rx.receive(beacon(9.9), rest);
      emit({seconds: 9.99, carriers: rx.snapshot()});
      expect(tune).toHaveBeenCalledTimes(1);
      if (cancel) {
        control.abort();
      } else {
        emit({seconds: 10, carriers: rx.snapshot()});
        await Promise.resolve();
        await Promise.resolve();
        const next = new SiteSurvey();
        next.receive(call(0.01), far);
        emit({seconds: 10, carriers: next.snapshot()});
      }
      await run;
      const last = publish.mock.calls.at(-1)![0];
      expect(last.index).toBe(cancel ? 0 : 1);
      expect(last.carriers.map((c) => c.hz)).toEqual(
        cancel ? [rest] : [rest, far]
      );
      expect(proposals(last.carriers)).toEqual([]);
      expect(tune).toHaveBeenCalledTimes(cancel ? 1 : 2);
      expect(restore).toHaveBeenCalledOnce();
    }
  });

  it("releases the receiver if tuning fails or telemetry stops", async () => {
    const windows = scanWindows("461.175", radio);
    const restore = vi.fn<() => Promise<void>>(async () => {});
    const scan = (tune: () => Promise<void>) =>
      runSurvey(
        () => ({tune, restore}),
        windows,
        10,
        new AbortController().signal,
        vi.fn<(progress: Progress) => void>()
      );
    await expect(
      scan(async () => {
        throw Error("USB removed");
      })
    ).rejects.toThrow("USB removed");
    vi.useFakeTimers();
    try {
      await Promise.all([
        expect(scan(async () => {})).rejects.toThrow("No DMR samples"),
        vi.advanceTimersByTimeAsync(11000)
      ]);
      expect(restore).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

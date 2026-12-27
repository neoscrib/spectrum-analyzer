import { describe, it, expect } from "vitest";
import { sourceDefaults } from "../sources/model";
import { DEFAULT_P25_MIX } from "../p25/audio";
import {
  CapacityTracker,
  captureCenter,
  channelSet,
  downlink,
  nextTune,
  slotOf,
  validatePlan,
  type CapacityPlan,
  type CapacityMessage,
} from "./capacity";
import type { DmrBatch, DmrEvent, DmrCall, DmrControls } from "./model";

const a = { number: 1, hz: 461150000 },
  b = { number: 2, hz: 461800000 },
  c = { number: 3, hz: 465250000 },
  d = { number: 8, hz: 470500000 };
const plan: CapacityPlan = { enabled: true, color: 8, repeaters: [d, a, b, c] };
const center = 461700000;
const radio = sourceDefaults("rtl");
const controls: DmrControls = {
  mix: DEFAULT_P25_MIX,
  listen: {},
  defaultListen: true,
  privateCalls: true,
};
const activity = [{ LSN: 5, Group: true, Target: 42 }];
const call: DmrCall = {
  ID: 1,
  Lane: 1,
  frequency: a.hz,
  Group: true,
  Target: 7,
  Source: 123,
  bursts: 7,
  last: 1.8,
  start: 1,
  slot: 1,
  End: false,
  Emergency: false,
  concealed: 0,
};

function report(
  At: number,
  Rest: number,
  extra: Partial<CapacityMessage> = {},
  Color = 8,
): DmrEvent {
  return {
    At,
    Color,
    Slot: 1,
    Errors: 0,
    SyncDistance: 0,
    State: "burst",
    Burst: "CSBK",
    Control: { Rest, Kind: "Site status", ...extra },
  };
}
function live(rest: number): DmrBatch {
  const rx = new CapacityTracker(true, 8);
  rx.receive(report(1, rest), a.hz);
  rx.receive(report(1.2, rest, { Activity: activity }), a.hz);
  return {
    frequency: a.hz,
    seconds: 2,
    source: "live",
    capacity: rx.snapshot(2, center, [a, b]),
    events: [],
    observations: [],
    bursts: 2,
    packets: 0,
    rejected: 0,
    protected: 0,
    privacy: 0,
    unsupported: 0,
    processingMs: 1,
  };
}

describe("Capacity Plus channel plan", () => {
  it("keeps slot numbers stable on sparse maps and stays conventional elsewhere", () => {
    expect(downlink(plan, 16)).toBe(d.hz);
    expect(slotOf(16)).toBe(2);
    expect(downlink(plan, 10)).toBeUndefined();
    expect(channelSet(plan, a.hz, center, 2400000)).toEqual([a, b]);
    expect(channelSet(plan, a.hz, a.hz + 10000, 30000)).toEqual([]);
    expect(channelSet(plan, a.hz + 1, center, 2400000)).toEqual([
      { number: 0, hz: a.hz + 1 },
    ]);
    expect(
      channelSet({ ...plan, enabled: false }, a.hz, center, 2400000),
    ).toEqual([{ number: 0, hz: a.hz }]);
    expect(() => validatePlan(plan)).not.toThrow();
    for (const repeaters of [
      [],
      [a, a],
      [a, { ...a, number: 2 }],
      [{ ...a, number: 9 }],
      [{ ...a, hz: Infinity }],
    ]) {
      expect(() => validatePlan({ ...plan, repeaters })).toThrow();
    }
    expect(() => validatePlan({ ...plan, color: 16 })).toThrow();
  });
  it("co-captures a mapped rest carrier without tuning into gaps or outside the native band", () => {
    const hz = captureCenter(plan, b.hz, a.hz, radio)!;
    expect(channelSet(plan, b.hz, hz, 2400000)).toEqual([a, b]);
    expect(Math.abs(hz - b.hz)).toBeGreaterThanOrEqual(25000);
    const narrow = captureCenter(plan, b.hz, a.hz, {
      ...radio,
      nativeRate: 400000,
    })!;
    expect(channelSet(plan, b.hz, narrow, 400000)).toEqual([b]);
    expect(
      captureCenter(plan, c.hz, undefined, {
        ...radio,
        frequencyRanges: [[a.hz, b.hz]],
      }),
    ).toBeUndefined();
    expect(
      captureCenter(plan, c.hz, undefined, { ...radio, canControl: false }),
    ).toBeUndefined();
  });
});

describe("Capacity Plus site tracking", () => {
  it("corroborates slot changes, keeps the matching site, ignores wrong colors, and expires assignments", () => {
    const rx = new CapacityTracker(true, null);
    const snap = (t: number) => rx.snapshot(t, center, [a, b]);
    rx.receive(report(0, 1, { Kind: "Short LC", Site: 1 }), a.hz);
    expect(snap(0).locked).toBe(false);
    rx.receive(report(0.6, 1, { Activity: activity }), a.hz);
    expect(snap(1)).toMatchObject({
      color: 8,
      site: 1,
      rest: 1,
      locked: true,
      activity,
    });
    rx.receive(report(1, 3), b.hz);
    rx.receive({ ...report(1.1, 3), State: "rejected" }, b.hz);
    rx.receive(report(1.2, 3, {}, 9), b.hz);
    expect(snap(3)).toMatchObject({ rest: 1, activity: [], blocks: 2 });
    rx.receive(report(3.1, 3), b.hz);
    rx.receive(report(3.3, 1, { Kind: "Voice grant" }), b.hz);
    expect(snap(4).moves.map((m) => m.rest)).toEqual([1, 3, 1]);
    expect(snap(9)).toMatchObject({ locked: false, searching: true });
    rx.retuned(9);
    expect(snap(10).searching).toBe(false);
    expect(snap(15).searching).toBe(true);
  });
  it("keeps an audible call, honors mute and solo, and prefers wanted traffic over a rest move", () => {
    const liveSite = live(16);
    expect(nextTune(plan, liveSite, controls)).toEqual({
      hz: c.hz,
      reason: "call",
    });
    expect(
      nextTune(plan, { ...liveSite, calls: [call] }, controls),
    ).toBeUndefined();
    expect(
      nextTune(
        plan,
        { ...liveSite, calls: [{ ...call, End: true }] },
        controls,
      ),
    ).toBeUndefined();
    expect(
      nextTune(
        plan,
        { ...liveSite, calls: [{ ...call, Suppression: "protected" }] },
        controls,
      )?.hz,
    ).toBe(c.hz);
    expect(
      nextTune(plan, liveSite, { ...controls, listen: { 42: false } }),
    ).toEqual({ hz: d.hz, reason: "rest" });
    expect(
      nextTune(plan, liveSite, {
        ...controls,
        mix: { ...controls.mix, solo: 1 },
      })?.hz,
    ).toBe(d.hz);
    expect(nextTune(plan, { ...liveSite, source: "replay" })).toBeUndefined();
    liveSite.capacity!.dwell = 0.5;
    expect(nextTune(plan, liveSite)).toBeUndefined();
  });
  it("doesn't guess missing frequencies or hop between co-captured repeaters", () => {
    for (const rest of [1, 4, 9]) {
      const site = live(rest);
      site.capacity!.activity = [
        { LSN: 2, Group: true, Target: 42 },
        { LSN: 16, Group: false, Target: 7 },
      ];
      expect(
        nextTune(plan, site, { ...controls, privateCalls: false }),
      ).toBeUndefined();
    }
  });
  it("reacquires a lost site, prioritizing the last rest slot after a long call", () => {
    const site = live(16);
    site.seconds = 20;
    Object.assign(site.capacity!, {
      locked: false,
      searching: true,
      dwell: 10,
      activity: [],
    });
    expect(nextTune(plan, site)).toEqual({ hz: c.hz, reason: "search" });
    site.calls = [{ ...call, End: true, last: 19 }];
    expect(nextTune(plan, site)).toEqual({ hz: d.hz, reason: "rest" });
  });
});

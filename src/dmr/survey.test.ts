import {expect, it, vi} from "vitest";
import {
  proposals,
  runSurvey,
  scanWindows,
  SiteSurvey,
  type ScanWindow,
  type Progress,
  type ScanReport
} from "./discovery";
import {radio, rest, traffic, far, beacon, call} from "./discovery.fixture";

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

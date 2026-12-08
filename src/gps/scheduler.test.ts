import { expect, it } from "vitest";
import { GpsSearchScheduler } from "./scheduler";
import { gpsSimdSupported } from "../dsp/gps-wasm";
it("validates the fixed-width SIMD probe on supported engines", () => {
  expect(gpsSimdSupported()).toBe(true);
});
it("keeps fast acquisition at the requested work cap", () => {
  const scheduler = new GpsSearchScheduler();
  let time = 0;
  for (let block = 0; block < 20; block++) {
    scheduler.run(
      65536 / 2400,
      0.2,
      4,
      () => {
        time += 0.1;
      },
      () => time,
    );
    expect(scheduler.cells).toBe(4);
    expect(scheduler.limited).toBe(false);
  }
});
it("paces expensive cells and repays overruns instead of accumulating live backlog", () => {
  const scheduler = new GpsSearchScheduler();
  let time = 0,
    cells = 0,
    maxCells = 0;
  const blocks = 120;
  for (let block = 0; block < blocks; block++) {
    scheduler.run(
      65536 / 2400,
      2,
      16,
      () => {
        time += 18;
        cells++;
      },
      () => time,
    );
    maxCells = Math.max(maxCells, scheduler.cells);
    expect(scheduler.limited).toBe(true);
  }
  expect(cells).toBeGreaterThan(10);
  expect(maxCells).toBe(1);
  expect(time).toBeLessThanOrEqual(blocks * 6 + 18);
});
it("gives tracking priority and resumes acquisition when processing headroom returns", () => {
  const scheduler = new GpsSearchScheduler();
  let time = 0;
  scheduler.run(
    65536 / 2400,
    0,
    4,
    () => {
      time += 1;
    },
    () => time,
  );
  const acquired = time;
  for (let block = 0; block < 10; block++) {
    scheduler.run(
      65536 / 2400,
      20,
      4,
      () => {
        time += 1;
      },
      () => time,
    );
    expect(scheduler.cells).toBe(0);
  }
  expect(time).toBe(acquired);
  scheduler.run(
    65536 / 2400,
    0.5,
    4,
    () => {
      time += 1;
    },
    () => time,
  );
  expect(scheduler.cells).toBeGreaterThan(0);
  scheduler.reset();
  scheduler.run(
    0.2,
    0,
    4,
    () => {
      time += 1;
    },
    () => time,
  );
  expect(scheduler.cells).toBe(0); // A tiny chunk cannot claim a full block's CPU budget.
});

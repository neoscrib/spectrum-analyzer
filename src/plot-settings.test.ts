import {afterEach, expect, it, vi} from "vitest";
import {defaultPlots, loadPlots, SpectrumClock} from "./plot-settings";

afterEach(() => vi.unstubAllGlobals());

it("keeps the existing RF gate by default and resets after a rate change", () => {
  const clock = new SpectrumClock();
  expect([0, 27, 30, 59, 60].filter((t) => clock.due(t))).toEqual([0, 30, 60]);
  clock.reset(5);
  expect([61, 62, 260, 261, 2000, 2001].filter((t) => clock.due(t))).toEqual([
    61, 261, 2000
  ]);
});

it.each([5, 10, 15, 20, 30, 60])(
  "targets %i RF fps without drifting by whole IQ blocks",
  (fps) => {
    const clock = new SpectrumClock(fps);
    const period = 65536 / 2400;
    let frames = 0;
    for (let i = 0; i * period < 10000; i++) {
      if (clock.due(i * period)) {
        frames++;
      }
    }
    expect(
      Math.abs(frames - Math.min(10000 / period, fps * 10))
    ).toBeLessThanOrEqual(1);
  }
);

it("keeps valid plot preferences and rejects corrupt or unsupported values independently", () => {
  const getItem = vi
    .fn<Storage["getItem"]>()
    .mockReturnValueOnce("broken")
    .mockReturnValueOnce(
      JSON.stringify({
        spectrumFps: 30,
        multiplex: {fps: 0, decayMs: 2000}
      })
    )
    .mockImplementation(() => {
      throw Error("storage blocked");
    });
  vi.stubGlobal("localStorage", {getItem});
  expect(loadPlots()).toEqual(defaultPlots);
  expect(loadPlots()).toEqual({
    spectrumFps: 30,
    multiplex: {fps: 10, decayMs: 2000}
  });
  expect(loadPlots()).toEqual(defaultPlots);
});

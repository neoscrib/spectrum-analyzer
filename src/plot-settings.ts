import {parseRecord, isRecord} from "./json";
export const plotSettingsKey = "spectrum-plot-settings";
export const multiplexRates = [5, 10, 15, 20, 30];
export const spectrumRates = [0, ...multiplexRates, 60];
export const decayTimesMs = [100, 200, 400, 600, 1000, 2000];

export interface MultiplexOptions {
  fps: number;
  decayMs: number;
}

export interface PlotSettings {
  spectrumFps: number;
  multiplex: MultiplexOptions;
}

export const defaultPlots: PlotSettings = {
  spectrumFps: 0, // Original timing: wait at least 30 ms between RF transforms.
  multiplex: {fps: 10, decayMs: 600}
};

export const loadPlots = (): PlotSettings => {
  try {
    const saved = parseRecord(localStorage.getItem(plotSettingsKey) ?? "{}");
    const multiplex = isRecord(saved.multiplex) ? saved.multiplex : {};
    const valid = (options: number[], value: unknown, fallback: number) =>
      typeof value === "number" && options.includes(value) ? value : fallback;
    return {
      spectrumFps: valid(
        spectrumRates,
        saved.spectrumFps,
        defaultPlots.spectrumFps
      ),
      multiplex: {
        fps: valid(multiplexRates, multiplex.fps, defaultPlots.multiplex.fps),
        decayMs: valid(
          decayTimesMs,
          multiplex.decayMs,
          defaultPlots.multiplex.decayMs
        )
      }
    };
  } catch {
    return defaultPlots;
  }
};

/** Schedule against wall time so faster-than-live replay stays bounded.
 * Carry fractional intervals across IQ blocks and skip missed deadlines. */
export class SpectrumClock {
  private next = -Infinity;
  constructor(private fps = 0) {}
  reset(fps = this.fps): void {
    this.fps = fps;
    this.next = -Infinity;
  }
  due(now: number): boolean {
    if (now < this.next) {
      return false;
    }
    if (this.fps === 0) {
      this.next = now + 30;
    } else {
      const period = 1000 / this.fps;
      this.next = (now - this.next >= period ? now : this.next) + period;
    }
    return true;
  }
}

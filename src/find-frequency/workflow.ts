import type {Settings} from "../model";
import type {ReceiverInfo} from "../sources/model";
import {
  searchBinHz,
  SearchEvidence,
  assessCandidate,
  confirmationCenters,
  normalizeRanges,
  orderWindows,
  planWindows,
  type Candidate,
  type SearchDwell,
  type SearchRange
} from "./model";

export type SearchStage =
  | "setup"
  | "baseline"
  | "ready"
  | "discovery"
  | "shortlist"
  | "confirmation"
  | "results"
  | "canceled"
  | "error";
export interface SearchState {
  stage: SearchStage;
  prompt: string;
  detail: string;
  completed: number;
  total: number;
  candidates: Candidate[];
  currentId?: number | undefined;
  clipping: number;
}
export const initialSearch: SearchState = {
  stage: "setup",
  prompt: "Find a signal you can trigger or influence.",
  detail: "",
  completed: 0,
  total: 0,
  candidates: [],
  clipping: 0
};
export interface SearchPort {
  measure(
    settings: Settings,
    usableRate: number,
    seconds: number,
    signal: AbortSignal,
    onSettled: () => void,
    reactionSeconds: number
  ): Promise<SearchDwell>;
  restore(): Promise<void>;
}
export class FrequencySearch {
  state: SearchState = {...initialSearch};
  private controller = new AbortController();
  private operation: Promise<void> | undefined;
  private restoration?: Promise<void>;
  private skip = false;
  readonly windows: number[];
  readonly evidence: SearchEvidence;
  readonly usableRate: number;
  readonly ranges: SearchRange[];
  constructor(
    readonly settings: Settings,
    receiver: ReceiverInfo,
    ranges: SearchRange[],
    readonly port: SearchPort,
    readonly publish: (state: SearchState) => void,
    readonly random = Math.random
  ) {
    if (settings.gain === null) {
      throw Error("Choose a fixed gain for the search.");
    }
    const limits = receiver.frequencyRanges ?? [
      [receiver.minHz, receiver.maxHz]
    ];
    this.ranges = normalizeRanges(ranges, limits);
    this.usableRate = Math.min(settings.sampleRate, receiver.nativeRate);
    this.windows = planWindows(this.ranges, this.usableRate, limits);
    if (!this.windows.length) {
      throw Error("The selected range cannot be measured with this receiver.");
    }
    this.evidence = new SearchEvidence(
      this.ranges,
      searchBinHz(this.ranges, settings.sampleRate)
    );
    this.limits = limits;
  }
  private limits: [number, number][];
  private emit(update: Partial<SearchState>) {
    this.state = {...this.state, ...update, clipping: this.evidence.clipping};
    this.publish({
      ...this.state,
      candidates: this.state.candidates.map((c) => ({...c}))
    });
  }
  private async observe(
    center: number,
    seconds: number,
    prompt: string,
    reaction = 0
  ) {
    this.controller.signal.throwIfAborted();
    const s = {
      ...this.settings,
      decoder: "none" as const,
      center,
      channel: center,
      span: this.settings.sampleRate
    };
    this.emit({prompt: "Tuning and settling…"});
    const result = await this.port.measure(
      s,
      this.usableRate,
      seconds,
      this.controller.signal,
      () => this.emit({prompt}),
      reaction
    );
    this.controller.signal.throwIfAborted();
    return result;
  }
  private execute(action: () => Promise<void>) {
    if (this.operation) {
      return this.operation;
    }
    const op = action().catch(async (error) => {
      const canceled = this.controller.signal.aborted;
      let message;
      if (canceled) {
        message = "Search canceled.";
      } else if (error instanceof Error) {
        message = error.message;
      } else {
        message = String(error);
      }
      try {
        await this.restore();
        if (canceled) {
          message = "Previous tuning and gain restored.";
        }
      } catch {
        message +=
          " Receiver unavailable; reconnect to restore the saved settings.";
      }
      this.emit({
        stage: canceled ? "canceled" : "error",
        prompt: canceled ? "Search canceled." : "Search stopped.",
        detail: message
      });
    });
    this.operation = op;
    void op.finally(() => {
      if (this.operation === op) {
        this.operation = undefined;
      }
    });
    return op;
  }
  private restore() {
    return (this.restoration ??= this.port.restore());
  }
  baseline(): Promise<void> {
    return this.execute(async () => {
      this.emit({
        stage: "baseline",
        prompt: "Leave your device idle while we measure background activity.",
        completed: 0,
        total: this.windows.length * 2
      });
      await this.sweep(
        "baseline",
        2,
        0.35,
        "Leave your device idle while we measure background activity."
      );
      this.emit({
        stage: "ready",
        prompt: "Background measured. Get ready to trigger your signal.",
        detail:
          "Start discovery when you are ready. Repeat brief transmissions throughout the scan."
      });
    });
  }
  discover(): Promise<void> {
    return this.execute(async () => {
      this.evidence.clearDiscovery();
      this.emit({
        stage: "discovery",
        candidates: [],
        completed: 0,
        total: this.windows.length * 3,
        detail: ""
      });
      await this.sweep(
        "discovery",
        3,
        0.5,
        "Trigger your signal now. If it only transmits briefly, repeat the action until the scan finishes."
      );
      const candidates = this.evidence.candidates();
      this.emit({
        stage: candidates.length ? "shortlist" : "results",
        candidates,
        prompt: candidates.length
          ? "Candidates found. Get ready for trigger and idle trials."
          : "No clear activity change found.",
        detail: candidates.length
          ? "Confirmation checks whether each signal follows your actions, then checks it again at a different tuner position."
          : "The scan did not find a signal that rose above background or changed its activity. Brief transmissions may have happened outside the observed window. Repeat discovery or narrow the search ranges."
      });
    });
  }
  private async sweep(
    stage: "baseline" | "discovery",
    passes: number,
    seconds: number,
    prompt: string
  ) {
    const start = this.random();
    for (let pass = 0; pass < passes; pass++) {
      for (const center of orderWindows(this.windows, pass, () => start)) {
        this.emit({
          detail: `Pass ${pass + 1} of ${passes} · measuring ${(Math.max(center - this.usableRate * 0.38, this.ranges[0]!.low) / 1e6).toFixed(4)}–${(Math.min(center + this.usableRate * 0.38, this.ranges.at(-1)!.high) / 1e6).toFixed(4)} MHz`
        });
        const d = await this.observe(center, seconds, prompt);
        this.evidence.add(stage, d);
        this.emit({
          completed: this.state.completed + 1,
          candidates: stage === "discovery" ? this.evidence.candidates() : []
        });
      }
    }
  }
  skipCandidate(): void {
    this.skip = true;
  }
  confirm(): Promise<void> {
    return this.execute(async () => {
      this.emit({
        stage: "confirmation",
        completed: 0,
        total: this.state.candidates.length * 10,
        detail: ""
      });
      for (const c of this.state.candidates) {
        this.skip = false;
        const frequencies: number[][] = [[], []];
        const centers = confirmationCenters(
          c.frequency,
          this.usableRate,
          this.evidence.binHz,
          this.limits
        );
        if (centers.length < 2) {
          continue;
        }
        this.emit({currentId: c.id});
        for (let trial = 0; trial < 5 && !this.skip; trial++) {
          const position = trial < 3 ? 0 : 1;
          const center = centers.at(position)!;
          for (const trigger of [true, false]) {
            if (this.skip) {
              break;
            }
            this.emit({
              detail: `Candidate ${(c.frequency / 1e6).toFixed(6)} MHz · trial ${trial + 1} of 5 · ${position === 0 ? "first" : "offset"} tuner position`
            });
            // Count from the trigger prompt, including quick button presses and
            // human reaction time. Idle trials give the user 1.2 s to stop first.
            // Settling samples never count toward either interval.
            const d = await this.observe(
              center,
              1.8 + this.random() * 1.7 + (trigger ? 1.2 : 0),
              trigger ? "Trigger the signal now" : "Leave your device idle",
              trigger ? 0 : 1.2
            );
            const hz = this.evidence.activity(c, d);
            if (trigger) {
              c.triggerTrials++;
              if (hz !== null) {
                c.triggerHits++;
                frequencies.at(position)!.push(hz);
              }
            } else {
              c.idleTrials++;
              if (hz !== null) {
                c.idleHits++;
              }
            }
            assessCandidate(c, frequencies, this.evidence.binHz);
            this.emit({completed: this.state.completed + 1});
          }
        }
      }
      const confirmed = this.state.candidates.filter((c) => c.confirmed);
      this.emit({
        stage: "results",
        currentId: undefined,
        prompt: confirmed.length
          ? `${confirmed.length} signal${confirmed.length === 1 ? "" : "s"} followed your prompts.`
          : "No repeatable result confirmed.",
        detail: confirmed.length
          ? "Select a frequency to use the normal spectrum and capture tools. These measurements identify activity; they do not identify a protocol or decode your device."
          : "Candidates did not reliably distinguish trigger intervals from idle intervals at both tuner positions. A signal may be too brief, weak, delayed, or unrelated to your device. Repeat discovery or adjust the ranges."
      });
    });
  }
  async cancel(): Promise<void> {
    this.controller.abort();
    if (this.operation) {
      await this.operation;
    } else {
      try {
        await this.restore();
        this.emit({
          stage: "canceled",
          prompt: "Search canceled.",
          detail: "Previous tuning and gain restored."
        });
      } catch {
        this.emit({
          stage: "error",
          prompt: "Receiver disconnected.",
          detail: "Saved tuning and gain will be used when you reconnect."
        });
      }
    }
  }
  async finish(): Promise<void> {
    await this.restore();
  }
}

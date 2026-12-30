import {useEffect, useMemo, useRef, useState} from "react";
import type {Settings} from "../model";
import type {ReceiverInfo} from "../sources/model";
import {
  normalizeRanges,
  planWindows,
  type Candidate
} from "../find-frequency/model";
import {
  FrequencySearch,
  initialSearch,
  type SearchPort,
  type SearchState
} from "../find-frequency/workflow";
import {editable} from "./search-range";

export interface FrequencySearchState {
  ending: boolean;
  held: React.RefObject<boolean>;
  setRanges: React.Dispatch<
    React.SetStateAction<{low: string; high: string}[]>
  >;
  setGain: React.Dispatch<React.SetStateAction<number>>;
  cancel: () => Promise<void>;
  callbacks: React.RefObject<{
    onCandidates: (c: Candidate[]) => void;
    onAcquire: (gain: number) => SearchPort;
    onTune: (c: Candidate) => Promise<void>;
  }>;
  locked: boolean;
  state: SearchState;
  ranges: {low: string; high: string}[];
  gain: number;
  estimate: string;
  begin: () => void;
  problem: string;
  searching: boolean;
  runner: React.RefObject<FrequencySearch | null>;
  setState: React.Dispatch<React.SetStateAction<SearchState>>;
  tuneCandidate: (c: Candidate) => Promise<void>;
}

interface FrequencySearchOptions {
  settings: Settings;
  receiver: ReceiverInfo;
  onCandidates: (c: Candidate[]) => void;
  onAcquire: (gain: number) => SearchPort;
  onTune: (c: Candidate) => Promise<void>;
  live: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export const useFrequencySearch = ({
  settings,
  receiver,
  onCandidates,
  onAcquire,
  onTune,
  live,
  setOpen
}: FrequencySearchOptions): FrequencySearchState => {
  const [ranges, setRanges] = useState(() => [editable(settings, receiver)]);
  const [gain, setGain] = useState(
    settings.gain ??
      Math.max(receiver.gain.min, Math.min(receiver.gain.max, 25.4))
  );
  const [state, setState] = useState<SearchState>(initialSearch);
  const [problem, setProblem] = useState("");
  const [ending, setEnding] = useState(false);
  const runner = useRef<FrequencySearch | null>(null);
  const held = useRef(false);
  const callbacks = useRef({onCandidates, onAcquire, onTune});
  callbacks.current = {onCandidates, onAcquire, onTune};
  useEffect(() => {
    if (!live && held.current) {
      setProblem(
        "Receiver disconnected. The search stopped; reconnect before trying again."
      );
      void runner.current?.cancel().finally(() => {
        held.current = false;
      });
    }
  }, [live]);
  useEffect(
    () => () => {
      void runner.current?.cancel();
    },
    []
  );
  const publish = (s: SearchState) => {
    setState(s);
    callbacks.current.onCandidates(s.candidates);
    if (s.stage === "error" || s.stage === "canceled") {
      held.current = false;
    }
  };
  const searching = ["baseline", "discovery", "confirmation"].includes(
    state.stage
  );
  const locked = held.current;
  const estimate = useMemo(() => {
    try {
      const normalized = normalizeRanges(
        ranges.map((r) => ({
          low: Number(r.low) * 1e6,
          high: Number(r.high) * 1e6
        })),
        receiver.frequencyRanges ?? [[receiver.minHz, receiver.maxHz]]
      );
      const count = planWindows(
        normalized,
        Math.min(settings.sampleRate, receiver.nativeRate),
        receiver.frequencyRanges ?? [[receiver.minHz, receiver.maxHz]]
      ).length;
      const seconds = Math.ceil(count * (2 * 0.47 + 3 * 0.62));
      return `${count.toLocaleString()} overlapping tuning windows · at least ${seconds < 60 ? `${seconds} seconds` : `${Math.ceil(seconds / 60)} minutes`} for background and discovery, plus tuning time and confirmation.`;
    } catch {
      /* Report invalid input on submission. */
      return "";
    }
  }, [
    ranges,
    settings.sampleRate,
    receiver.nativeRate,
    receiver.minHz,
    receiver.maxHz,
    receiver.frequencyRanges
  ]);
  const begin = () => {
    setProblem("");
    let acquired: SearchPort | undefined;
    try {
      const limits = receiver.frequencyRanges ?? [
        [receiver.minHz, receiver.maxHz]
      ];
      const selected = normalizeRanges(
        ranges.map((r) => ({
          low: Number(r.low) * 1e6,
          high: Number(r.high) * 1e6
        })),
        limits
      );
      planWindows(
        selected,
        Math.min(settings.sampleRate, receiver.nativeRate),
        limits
      );
      if (
        !Number.isFinite(gain) ||
        gain < receiver.gain.min ||
        gain > receiver.gain.max
      ) {
        throw Error("Choose a gain within the receiver’s supported limits.");
      }
      const fixedGain = Number(
        (
          receiver.gain.min +
          Math.round((gain - receiver.gain.min) / receiver.gain.step) *
            receiver.gain.step
        ).toFixed(6)
      );
      const port = (acquired = callbacks.current.onAcquire(
        Math.max(receiver.gain.min, Math.min(receiver.gain.max, fixedGain))
      ));
      held.current = true;
      runner.current = new FrequencySearch(
        {...settings, gain: fixedGain},
        receiver,
        selected,
        port,
        publish
      );
      void runner.current.baseline();
    } catch (error) {
      if (acquired) {
        void acquired
          .restore()
          .catch(() => {})
          .finally(() => {
            held.current = false;
          });
      }
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };
  const cancel = async () => {
    setEnding(true);
    try {
      await runner.current?.cancel();
      held.current = false;
      callbacks.current.onCandidates([]);
    } finally {
      setEnding(false);
    }
  };
  const tuneCandidate = async (c: Candidate) => {
    setEnding(true);
    try {
      await runner.current?.finish();
      held.current = false;
      await callbacks.current.onTune(c);
      callbacks.current.onCandidates([]);
      runner.current = null;
      setOpen(false);
      setState(initialSearch);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setEnding(false);
    }
  };

  return {
    ending,
    held,
    setRanges,
    setGain,
    cancel,
    callbacks,
    locked,
    state,
    ranges,
    gain,
    estimate,
    begin,
    problem,
    searching,
    runner,
    setState,
    tuneCandidate
  };
};

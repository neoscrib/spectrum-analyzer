import {required} from "../required.ts";
import type {AcquireSurvey} from "../dmr/discovery";
import type {SearchPort} from "../find-frequency/workflow";
import type {Settings} from "../model";
import type {ReceiverState} from "./useReceiverState";
import type {DecoderState} from "./useDecoderState";
import type {PlotState} from "./usePlotState";

export interface SearchActions {
  acquireSurvey: AcquireSurvey;
  acquireFrequencySearch: (gain: number) => SearchPort;
}

export const createSearch = (
  hardware: ReceiverState,
  signals: DecoderState,
  plotState: PlotState
): SearchActions => {
  const {
    sourceRef,
    receiverBusy,
    findLock,
    recordLocked,
    recordIntent,
    settingsRef,
    setSearchMode,
    setError,
    audio,
    setSettings,
    fft,
    surveySink,
    radio,
    rfDraft,
    setPlaying,
    setRfDraft
  } = hardware;
  const {setDmr, appliedMonitor, setAppliedMonitor} = signals;
  const {setFrozen, setSpectrumVisible, setSpectrumOpen} = plotState;
  const lockForSearch = (mode: "frequency" | "dmr") => {
    if (
      sourceRef.current !== "live" ||
      receiverBusy ||
      findLock.current ||
      recordLocked ||
      recordIntent.current
    ) {
      throw Error(
        "Finish the current receiver operation or recording before searching."
      );
    }
    const previous = structuredClone(settingsRef.current);
    findLock.current = true;
    setSearchMode(mode);
    setError("");
    audio.clear();
    return previous;
  };
  const unlockSearch = (previous: Settings) => {
    settingsRef.current = previous;
    setSettings(previous);
    fft.current = null;
    findLock.current = false;
    setSearchMode(null);
  };
  const acquireSurvey: AcquireSurvey = (report) => {
    const previous = lockForSearch("dmr");
    setDmr(null);
    surveySink.current = report;
    return {
      tune: async ({center, frequencies}) => {
        const tuned = {
          ...previous,
          center,
          channel: required(frequencies[0], "DMR survey channel")
        };
        await radio.update({...tuned, dmrScan: frequencies});
        fft.current = null;
        setSettings(tuned);
      },
      restore: async () => {
        surveySink.current = null;
        try {
          if (sourceRef.current === "live") {
            await radio.update(previous);
          }
        } finally {
          audio.clear();
          unlockSearch(previous);
        }
      }
    };
  };
  const acquireFrequencySearch = (gain: number): SearchPort => {
    const previous = lockForSearch("frequency");
    const monitor = appliedMonitor;
    const draft = {...rfDraft};
    setFrozen(false);
    setSpectrumVisible(true);
    setSpectrumOpen(true);
    audio.pause();
    setPlaying(false);
    setAppliedMonitor(null);
    return {
      measure: async (s, rate, seconds, signal, settled, reaction) =>
        radio.measureFrequency(
          {...s, gain},
          rate,
          seconds,
          signal,
          () => {
            setSettings({...s, gain});
            setRfDraft({gain, auto: false, ppm: String(s.ppm)});
            fft.current = null;
            settled();
          },
          reaction
        ),
      restore: async () => {
        try {
          if (sourceRef.current !== "live") {
            throw Error("Receiver disconnected.");
          }
          await radio.update(previous, monitor);
          setAppliedMonitor(monitor);
        } finally {
          // Preserve the saved configuration even when the USB device vanished.
          unlockSearch(previous);
          setRfDraft(draft);
        }
      }
    };
  };

  return {acquireSurvey, acquireFrequencySearch};
};

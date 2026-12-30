import {destination} from "../recording/destination";
import type {Schedule} from "../recording/schedules";
import type {
  RecordingRequest,
  RecordingState,
  RecordingSink
} from "../recording/model";
import type {ReceiverState} from "./useReceiverState";
import type {DecoderState} from "./useDecoderState";
import type {TuningActions} from "./createTuning";

export interface RecordingActions {
  recordNow: (request: RecordingRequest) => Promise<void>;
  scheduledRecording: (plan: Schedule) => Promise<string>;
}

export const createRecording = (
  hardware: ReceiverState,
  signals: DecoderState,
  tuning: TuningActions
): RecordingActions => {
  const {
    recordIntent,
    recordLocked,
    busy,
    findLock,
    active,
    source,
    recording,
    radio,
    settingsRef,
    sourceRef,
    setError,
    setRecordPreparing,
    receiver,
    temporaryTuning,
    setRfDraft,
    setSettings,
    rfDraft
  } = hardware;
  const {appliedMonitor} = signals;
  const {apply} = tuning;
  const startRecording = async (
    request: RecordingRequest,
    plan?: Schedule
  ): Promise<string> => {
    if (
      recordIntent.current ||
      recordLocked ||
      busy ||
      findLock.current ||
      !active ||
      source === "replay"
    ) {
      throw Error("Receiver busy or unavailable.");
    }
    if (
      plan &&
      (recording.blob || (recording.metadata && !recording.metadataSaved))
    ) {
      throw Error("Download or discard the previous capture first.");
    }
    const session = radio;
    const previous = settingsRef.current;
    const current = plan
      ? {...plan.settings, acceleration: previous.acceleration}
      : previous;
    if (current.sampleRate !== previous.sampleRate) {
      throw Error(
        "The saved tuning requires " + current.sampleRate / 1e6 + " MSPS."
      );
    }
    const originalSource = sourceRef.current;
    const retune =
      !!plan &&
      (JSON.stringify(current) !== JSON.stringify(previous) ||
        JSON.stringify(plan.monitor) !== JSON.stringify(appliedMonitor));
    recordIntent.current = true;
    setError("");
    setRecordPreparing(true);
    let sink: RecordingSink | undefined;
    let restore = false;
    let status = "";
    try {
      sink = await destination(
        request,
        current,
        source === "test" || !!receiver.generated,
        source === "live" ? receiver.format : "cu8"
      );
      if (
        sourceRef.current !== originalSource ||
        settingsRef.current !== previous ||
        !session.isRunning
      ) {
        throw Error(
          "Receiver changed while preparing storage. Start the recording again."
        );
      }
      if (retune) {
        temporaryTuning.current = true;
        if (!(await apply(current, plan.monitor, false, undefined, true))) {
          throw Error("Could not apply saved tuning.");
        }
        restore = true;
        setRfDraft({
          gain: current.gain ?? 25.4,
          auto: current.gain === null,
          ppm: String(current.ppm)
        });
      }
      const finished = new Promise<RecordingState>((resolve, reject) => {
        try {
          session.startRecording(sink!, request.seconds, resolve);
          sink = undefined;
        } catch (e) {
          reject(e);
        }
      });
      setRecordPreparing(false);
      // Normal completion follows the sample clock. Bound a stalled scheduled
      // stream so it cannot hold the receiver indefinitely.
      const timer = plan
        ? window.setTimeout(
            () => void session.stopRecording("Scheduled capture timed out"),
            (request.seconds + 3) * 1000
          )
        : undefined;
      if (!plan) {
        recordIntent.current = false;
      }
      let result: RecordingState;
      try {
        result = await finished;
      } finally {
        clearTimeout(timer);
      }
      if (result.reason === "Receiver or decoder configuration changed") {
        restore = false;
      }
      status =
        result.phase === "error"
          ? result.reason
          : (result.reason === "Requested duration reached"
              ? "Saved"
              : "Saved · " + result.reason) +
            " · " +
            result.info!.filename;
    } finally {
      if (sink) {
        await sink.abort().catch(() => {});
      }
      if (restore && temporaryTuning.current) {
        if (session.isRunning && sourceRef.current === originalSource) {
          if (
            !(await apply(previous, appliedMonitor, false, undefined, true))
          ) {
            status += " · Could not restore tuning";
          }
        } else {
          setSettings(previous);
        }
        setRfDraft(rfDraft);
      }
      temporaryTuning.current = false;
      recordIntent.current = false;
      setRecordPreparing(false);
    }
    return status;
  };
  const recordNow = async (request: RecordingRequest) => {
    try {
      await startRecording(request);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setError(e instanceof Error ? e.message : String(e));
      }
    }
  };
  const scheduledRecording = (plan: Schedule) => {
    return startRecording(
      {
        kind: plan.kind,
        seconds: plan.interval.seconds,
        folder: plan.folder,
        title: plan.name,
        mode: "library"
      },
      plan
    );
  };

  return {recordNow, scheduledRecording};
};

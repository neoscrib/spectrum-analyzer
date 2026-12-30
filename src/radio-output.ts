import {generatedReceiver} from "./sources/provenance";
import type {Frame} from "./types";
import {decoders} from "./decoders";
import {CaptureRecorder} from "./recording/recorder";
import {AudioTimeline} from "./recording/wav";
import {opusSink} from "./recording/opus";
import {
  idleRecording,
  type RecordingSink,
  type RecordingState
} from "./recording/model";
import type {RadioRuntime} from "./radio-runtime";

export const speechFrame = (runtime: RadioRuntime, frame: Frame): void => {
  if (!runtime.speechEnabled || !runtime.settings) {
    return;
  }
  const s = runtime.settings;
  const pcm = decoders.find((d) => d.id === s.decoder)?.speechInput === "pcm";
  for (const event of frame.events) {
    if (event.type !== "speech-audio" && !(event.type === "audio" && pcm)) {
      continue;
    }
    const packet =
      event.type === "speech-audio"
        ? event
        : {
            samples: event.samples.slice(),
            sampleRate: event.sampleRate,
            channels: event.channels,
            startSeconds: event.firstSample / runtime.speechInput.sampleRate,
            streamId: s.decoder,
            receiver: {
              id: s.decoder,
              label: s.decoder.toUpperCase(),
              frequencyHz: s.channel,
              modulation: s.decoder.toUpperCase(),
              source: "live" as const,
              bandwidthHz: s.bandwidth
            }
          };
    runtime.speechReference ??= Date.now() - packet.startSeconds * 1000;
    const inputSource = () => {
      if (runtime.source === "replay") {
        return "replay";
      }
      if (
        runtime.source === "test" ||
        generatedReceiver(runtime.speechInput.metadata)
      ) {
        return "test";
      }
      return "live";
    };
    const recordingStatus = () => {
      if (runtime.recorder?.state.phase === "recording") {
        return runtime.recorder.state.info?.filename;
      }
      if (runtime.replayState?.phase === "playing") {
        return runtime.replayState.name;
      }
      return undefined;
    };
    runtime.session.onSpeech({
      ...packet,
      epoch: runtime.speechEpoch,
      referenceMs: runtime.speechReference,
      receiver: {
        ...packet.receiver,
        source: inputSource(),
        recordingFilename: recordingStatus()
      }
    });
  }
};

export const startRecording = (
  runtime: RadioRuntime,
  sink: RecordingSink,
  seconds: number,
  onFinish?: (state: RecordingState) => void
): void => {
  if (
    !runtime.running ||
    !runtime.settings ||
    runtime.commands.length ||
    runtime.recentering
  ) {
    throw Error("Start a source and finish tuning before recording.");
  }
  if (
    runtime.recorder &&
    ["recording", "saving"].includes(runtime.recorder.state.phase)
  ) {
    throw Error("Finish the current recording first.");
  }
  if (runtime.source === "replay") {
    throw Error(
      "Replay reads the original IQ file; stop replay before recording a source."
    );
  }
  const opus = sink.filename.endsWith(".opus");
  const audio = opus || sink.filename.endsWith(".wav");
  if (
    audio &&
    !decoders
      .find((d) => d.id === runtime.settings?.decoder)
      ?.outputs.includes("audio")
  ) {
    throw Error("Choose a decoder with audio output.");
  }
  const recorder = new CaptureRecorder(
    opus ? opusSink(sink) : sink,
    {
      ...(audio ? {audio, opus} : {}),
      filename: sink.filename,
      source: runtime.source,
      receiver:
        runtime.source === "live"
          ? structuredClone(runtime.device?.info)
          : undefined,
      settings:
        runtime.settings.decoder === "meteor" &&
        runtime.meteorAppliedBias !== undefined
          ? {
              ...runtime.settings,
              meteor: {
                ...runtime.settings.meteor,
                frequencyBiasHz: runtime.meteorAppliedBias
              }
            }
          : runtime.settings,
      startedAt: new Date().toISOString()
    },
    seconds,
    (state) => {
      if (runtime.recorder !== recorder) {
        return;
      }
      if (state.phase !== "recording") {
        runtime.post({type: "recording", id: 0});
      }
      runtime.session.onRecording(state);
      if (state.phase === "complete" || state.phase === "error") {
        runtime.audioCapture = undefined;
        onFinish?.(state);
      }
    }
  );
  runtime.recorder = recorder;
  if (audio) {
    runtime.audioCapture = new AudioTimeline(
      runtime.settings.sampleRate,
      ["p25", "dmr", "nxdn"].includes(runtime.settings.decoder),
      seconds,
      (bytes) => recorder.push(bytes)
    );
  }
  runtime.session.onRecording({
    ...recorder.state,
    info: structuredClone(recorder.state.info)
  });
  runtime.recordingId++;
  if (!audio) {
    runtime.post({type: "recording", id: runtime.recordingId});
  }
};

export const stopRecording = async (
  runtime: RadioRuntime,
  reason = "Stopped by user"
): Promise<void> => {
  const recorder = runtime.recorder;
  if (!recorder || ["complete", "error"].includes(recorder.state.phase)) {
    return;
  }
  runtime.post({type: "recording", id: 0});
  runtime.audioCapture?.flush();
  await recorder.finish(reason);
};

export const clearRecording = (runtime: RadioRuntime): void => {
  if (
    runtime.recorder &&
    ["recording", "saving"].includes(runtime.recorder.state.phase)
  ) {
    return;
  }
  runtime.recorder = undefined;
  runtime.session.onRecording({...idleRecording});
};

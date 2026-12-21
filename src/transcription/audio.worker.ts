import { SpeechPreparation } from "./preparation";
import type { SpeechAudio, TranscriptionConfig } from "./types";
import { inspectAudioWav, monoAudio } from "../same/wav";
import { SpeechResampler } from "./resampler";
let preparation: SpeechPreparation | undefined;
self.onmessage = async ({
  data,
}: MessageEvent<
  | { type: "configure"; config: TranscriptionConfig }
  | { type: "audio"; packet: SpeechAudio }
  | { type: "end"; reason: string }
  | { type: "benchmark"; file: File; seconds: number; prompt: string }
>) => {
  try {
    if (data.type === "configure") {
      preparation?.end("transcription settings changed");
      preparation = new SpeechPreparation(data.config, (event) =>
        postMessage(
          event,
          event.type === "segment" ? [event.request.audio.buffer] : [],
        ),
      );
    } else if (data.type === "benchmark") {
      const f = await inspectAudioWav(data.file),
        frames = Math.min(f.length / f.stride, f.rate * data.seconds);
      const audio = new SpeechResampler(f.rate, 1).process(
        monoAudio(
          await data.file
            .slice(f.offset, f.offset + frames * f.stride)
            .arrayBuffer(),
          f,
        ),
      );
      const now = Date.now(),
        durationMs = audio.length / 16;
      const request = {
        id: crypto.randomUUID(),
        receiver: {
          id: "benchmark",
          label: data.file.name,
          frequencyHz: 0,
          modulation: "PCM",
          source: "file",
        },
        startedAt: now,
        endedAt: now + durationMs,
        durationMs,
        audioStartedAt: now,
        chunk: 0,
        overlapMs: 0,
        audio,
        prompt: data.prompt,
      };
      postMessage({ type: "segment", request }, [audio.buffer]);
    } else if (data.type === "audio") {
      try {
        preparation?.push(data.packet);
      } finally {
        postMessage({ type: "ack", bytes: data.packet.samples.byteLength });
      }
    } else preparation?.end(data.reason);
  } catch (error) {
    postMessage({
      type: "error",
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
setInterval(() => preparation?.expire(), 250);

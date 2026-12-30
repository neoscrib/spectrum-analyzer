import {appendTranscript} from "./text";
import type {SegmentEvent} from "./segmenter";
import type {TranscriptionRequest, Transmission} from "./types";
import {type TranscriptSession, transmissionInfo} from "./session";

export const receive = (
  session: TranscriptSession,
  event: SegmentEvent
): void => {
  if (!session.state.enabled) {
    return;
  }
  if (event.type === "started") {
    session.captures.add(event.transmission.id);
    session.row(event.transmission);
    session.emit({
      type: "transmission.started",
      transmission: transmissionInfo(event.transmission)
    });
  } else if (event.type === "ended") {
    session.captures.delete(event.transmission.id);
    const old = session.row(event.transmission);
    const pending =
      session.active?.request.id === old.id ||
      session.queue.some((q) => q.request.id === old.id);
    const replacementStatus = () => {
      if (old.status === "dropped" || old.status === "failed") {
        return old.status;
      }
      if (event.discarded) {
        return "filtered";
      }
      if (old.text) {
        return "completed";
      }
      return "filtered";
    };
    const row = session.update(event.transmission, {
      ...transmissionInfo(event.transmission),
      ...(!pending
        ? {
            status: replacementStatus()
          }
        : {})
    });
    session.emit({
      type: "transmission.completed",
      transmission: transmissionInfo(event.transmission)
    });
    if (!pending) {
      session.save(row);
    }
  } else {
    enqueue(session, event.request);
  }
  session.publish();
};

export const enqueue = (
  session: TranscriptSession,
  request: TranscriptionRequest
): void => {
  if (!session.state.enabled) {
    return;
  }
  if (session.config.receivers[request.receiver.id]?.enabled === false) {
    drop(session, request, "Receiver transcription disabled");
    return;
  }
  const audioMs = request.audio.length / 16;
  if (!audioMs || audioMs > 30000 || !Number.isFinite(audioMs)) {
    throw Error(
      "Speech segments must contain at most 30 seconds of 16 kHz PCM."
    );
  }
  if (
    session.queue.length >= 8 ||
    session.queue.reduce((n, q) => n + q.audioMs, 0) + audioMs > 120000
  ) {
    drop(
      session,
      request,
      "Inference queue full (8 waiting segments / 120 seconds); newest segment discarded."
    );
    return;
  }
  const row = session.update(request, {
    endedAt: request.endedAt,
    durationMs: request.durationMs,
    status: "queued"
  });
  session.queue.push({request, queuedAt: performance.now(), audioMs});
  session.emit({type: "transcription.queued", transcript: row});
  session.publish();
  void pump(session);
};

export const drop = (
  session: TranscriptSession,
  tx: Transmission,
  reason: string
): void => {
  session.state.dropped++;
  const row = session.update(tx, {status: "dropped", error: reason});
  session.emit({type: "transcription.dropped", transcript: row, reason});
  session.save(row);
  session.publish();
};

export const pump = async (session: TranscriptSession): Promise<void> => {
  if (
    session.active ||
    !session.state.enabled ||
    session.state.phase !== "ready" ||
    !session.queue.length
  ) {
    return;
  }
  const generation = session.generation;
  const item = session.queue.shift()!;
  session.active = item;
  const request = item.request;
  const wait = performance.now() - item.queuedAt;
  const row = session.update(request, {status: "transcribing"});
  session.emit({type: "transcription.started", transcript: row});
  session.publish();
  let started = performance.now();
  try {
    if (!session.initialized) {
      const runtime = await session.provider.initialize(
        session.config,
        session.abort?.signal
      );
      if (generation !== session.generation) {
        return;
      }
      session.state.runtime = runtime;
      session.initialized = true;
    }
    started = performance.now();
    const result = await session.provider.transcribe(
      request,
      session.abort?.signal
    );
    if (generation !== session.generation) {
      return;
    }
    const inference = performance.now() - started;
    const old = session.row(request);
    const text = appendTranscript(old.text, result.text, request.overlapMs > 0);
    const segments = result.segments.map((s) => ({
      ...s,
      startMs: s.startMs + request.audioStartedAt - old.startedAt,
      endMs: s.endMs + request.audioStartedAt - old.startedAt
    }));
    let segmentCharacters = 0;
    const retainedSegments = [...old.segments, ...segments]
      .slice(-1000)
      .reverse()
      .filter((s) => {
        segmentCharacters += s.text.length;
        return segmentCharacters <= 64000;
      })
      .reverse();
    const stillPending = session.queue.some((q) => q.request.id === old.id);
    const transcriptStatus = () => {
      if (stillPending) {
        return "queued";
      }
      if (session.captures.has(old.id)) {
        return "capturing";
      }
      if (text) {
        return "completed";
      }
      return "filtered";
    };
    const completed = session.update(request, {
      text: text.slice(0, 64000),
      truncated: old.truncated || text.length > 64000,
      status: transcriptStatus(),
      chunks: old.chunks + 1,
      inferenceDurationMs: old.inferenceDurationMs + inference,
      queueDurationMs: old.queueDurationMs + wait,
      segments: retainedSegments,
      averageLogProbability: result.averageLogProbability,
      noSpeechProbability: result.noSpeechProbability,
      vadMaxProbability: result.vadMaxProbability
    });
    if (!session.processedIds.has(old.id)) {
      session.state.processed++;
      session.processedIds.add(old.id);
      if (session.processedIds.size > 1000) {
        session.processedIds.delete(
          session.processedIds.values().next().value!
        );
      }
    }
    session.state.lastRtf = inference / item.audioMs;
    session.state.lastAudioMs = item.audioMs;
    session.state.lastInferenceMs = inference;
    session.state.lastQueueMs = wait;
    if (session.state.runtime) {
      session.state.runtime = {
        ...session.state.runtime,
        memoryBytes: result.memoryBytes
      };
    }
    session.emit({type: "transcription.completed", transcript: completed});
    session.save(completed);
  } catch (error) {
    if (generation !== session.generation) {
      return;
    }
    session.initialized = false;
    await session.provider.dispose();
    session.state.failed++;
    const reason = error instanceof Error ? error.message : String(error);
    const failed = session.update(request, {status: "failed", error: reason});
    session.emit({type: "transcription.failed", transcript: failed, reason});
    session.save(failed);
  } finally {
    if (generation === session.generation) {
      session.active = undefined;
      session.publish();
      void pump(session);
    }
  }
};

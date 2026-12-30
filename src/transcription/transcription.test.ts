import {describe, expect, it, vi} from "vitest";
import {SpeechResampler} from "./resampler";
import {PreRoll, TransmissionSegmenter, type SegmentEvent} from "./segmenter";
import {SpeechPreparation} from "./preparation";
import {transcriptionDefaults, validateTranscription} from "./config";
import {appendTranscript} from "./text";
import {
  retainedTranscripts,
  type StoredTranscript,
  type TranscriptHistory
} from "./history";
import {TranscriptionController} from "./controller";
import {verifyModel} from "./model-store";
import {speechModel} from "./models";
import type {
  SpeechAudio,
  SpeechReceiver,
  TranscriptionProvider,
  TranscriptionRequest,
  TranscriptionResult,
  TransmissionTranscript,
  TranscriptionEvent
} from "./types";

const config = () => structuredClone(transcriptionDefaults);
const receiver: SpeechReceiver = {
  id: "one",
  label: "Receiver one",
  frequencyHz: 162425000,
  modulation: "NFM",
  source: "test"
};
const tone = (rate: number, hz: number, seconds = 1) =>
  Float32Array.from(
    {length: Math.round(rate * seconds)},
    (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate)
  );
const rms = (x: Float32Array) =>
  Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const segments = (events: SegmentEvent[]) =>
  events.filter((e) => e.type === "segment").map((e) => e.request);

describe("speech PCM preparation", () => {
  it.each([8000, 16000, 24000, 44100, 48000, 96000])(
    "resamples %i Hz continuously with stable tone frequency and amplitude",
    (rate) => {
      const input = tone(rate, 1000);
      const r = new SpeechResampler(rate, 1);
      const out = r.process(input);
      expect(Math.abs(out.length - 16000)).toBeLessThan(2);
      expect(rms(out.subarray(1000))).toBeCloseTo(0.5 / Math.sqrt(2), 2);
      const crossings = out
        .subarray(1000)
        .reduce(
          (sum, v, i, a) => sum + Number(i > 0 && v >= 0 && a[i - 1] < 0),
          0
        );
      expect((crossings / (out.length - 1000)) * 16000).toBeCloseTo(1000, -1);
      const chunked = new SpeechResampler(rate, 1);
      const parts: Float32Array[] = [];
      for (let i = 0; i < input.length; i += 137) {
        parts.push(chunked.process(input.slice(i, i + 137)));
      }
      expect(Float32Array.from(parts.flatMap((p) => Array.from(p)))).toEqual(
        out
      );
    }
  );
  it("attenuates frequencies that would alias into speech, and averages stereo", () => {
    const rejected = new SpeechResampler(48000, 1).process(tone(48000, 12000));
    expect(20 * Math.log10(rms(rejected.subarray(1000)) / 0.354)).toBeLessThan(
      -55
    );
    const stereo = Float32Array.from({length: 9600}, (_, i) =>
      i % 2 ? 0.5 : -0.5
    );
    expect(rms(new SpeechResampler(48000, 2).process(stereo))).toBe(0);
    expect(() =>
      new SpeechResampler(48000, 1).process(new Float32Array([NaN]))
    ).toThrow("non-finite");
  });
  it("keeps circular pre-roll in chronological order", () => {
    const ring = new PreRoll(3);
    [1, 2, 3, 4, 5].forEach((n) => ring.push(n));
    expect([...ring.snapshot()]).toEqual([3, 4, 5]);
    expect(new PreRoll(0).snapshot()).toHaveLength(0);
  });
});

describe("radio transmission boundaries", () => {
  function setup(overrides = {}) {
    const events: SegmentEvent[] = [];
    const s = new TransmissionSegmenter(
      {...config(), ...overrides},
      receiver,
      100000,
      (e) => events.push(e)
    );
    let seconds = 0;
    return {
      events,
      s,
      push: (ms: number, gate: boolean, value = 0.2) => {
        s.push(new Float32Array(ms * 16).fill(value), seconds, gate);
        seconds += ms / 1000;
      }
    };
  }
  it("preserves pre-roll, RF timestamps, post-roll and metadata", () => {
    const {s, events, push} = setup();
    push(800, false, 0.01);
    push(500, true, 0.2);
    push(800, false, 0);
    s.finish("stop");
    const [r] = segments(events);
    expect(r.audio.length).toBe(1750 * 16);
    expect(r.startedAt).toBe(100300);
    expect(r.endedAt).toBe(102050);
    expect(r.audio[0]).toBeCloseTo(0.01);
    expect(r.receiver).toEqual(receiver);
    expect(events.filter((e) => e.type === "ended")).toHaveLength(1);
  });
  it("coalesces chatter and short pauses, rejects brief noise", () => {
    const {s, events, push} = setup();
    push(100, true);
    push(300, false);
    push(100, true);
    push(400, false);
    push(200, true);
    push(800, false);
    push(50, true);
    push(800, false);
    s.finish("stop");
    expect(segments(events)).toHaveLength(1);
    expect(events.filter((e) => e.type === "started")).toHaveLength(2);
    expect(
      events.filter((e) => e.type === "ended").map((e) => e.discarded)
    ).toEqual([false, true]);
  });
  it("splits continuous transmissions with exact overlap and one logical identity", () => {
    const {s, events, push} = setup({maxMs: 3000, overlapMs: 1000});
    push(7600, true);
    s.finish("retuned");
    const rs = segments(events);
    expect(rs.map((r) => r.audio.length / 16)).toEqual([
      3000, 3000, 3000, 1600
    ]);
    expect(new Set(rs.map((r) => r.id)).size).toBe(1);
    expect(rs.map((r) => r.chunk)).toEqual([0, 1, 2, 3]);
    expect(rs[1].audioStartedAt - rs[0].audioStartedAt).toBe(2000);
    expect(rs.slice(1).every((r) => r.overlapMs === 1000)).toBe(true);
  });
  it("flushes partial frames without recursion or duplicated samples", () => {
    const {s, events} = setup({preRollMs: 0});
    s.push(new Float32Array(16000 + 73).fill(0.1), 0, true);
    s.finish("removed");
    expect(segments(events)[0].audio.length).toBe(16073);
    expect(events.filter((e) => e.type === "ended")).toHaveLength(1);
  });
  it("keeps receivers separate and flushes a retune / rate / epoch change", () => {
    const events: SegmentEvent[] = [];
    const p = new SpeechPreparation(config(), (e) => events.push(e));
    const packet = (id: string, epoch: string, rate = 24000): SpeechAudio => ({
      epoch,
      streamId: id,
      receiver: {
        ...receiver,
        id,
        frequencyHz: id === "a" ? 100000000 : 101000000
      },
      samples: tone(rate, id === "a" ? 1000 : 2000, 0.6),
      sampleRate: rate,
      channels: 1,
      startSeconds: 0,
      referenceMs: 100000,
      gate: true
    });
    p.push(packet("a", "first"), 0);
    p.push(packet("b", "first"), 10);
    p.push(packet("a", "second", 48000), 20);
    p.end("disconnect");
    const rs = segments(events);
    expect(rs).toHaveLength(3);
    expect(rs.map((r) => r.receiver.id).sort()).toEqual(["a", "a", "b"]);
    expect(new Set(rs.map((r) => r.id)).size).toBe(3);
    expect(rs[0].endReason).toContain("input changed");
    const power = (audio: Float32Array, hz: number) => {
      const part = audio.subarray(1000);
      let re = 0;
      let im = 0;
      for (const [i, sample] of part.entries()) {
        re += sample * Math.cos((2 * Math.PI * hz * i) / 16000);
        im += sample * Math.sin((2 * Math.PI * hz * i) / 16000);
      }
      return re * re + im * im;
    };
    for (const r of rs) {
      const hz = r.receiver.id === "a" ? 1000 : 2000;
      expect(power(r.audio, hz)).toBeGreaterThan(
        100 * power(r.audio, hz === 1000 ? 2000 : 1000)
      );
    }
  });
  it("expires an ended digital voice stream using observed samples only", () => {
    const events: SegmentEvent[] = [];
    const p = new SpeechPreparation(config(), (e) => events.push(e));
    p.push(
      {
        epoch: "e",
        streamId: "call",
        receiver,
        samples: tone(8000, 500, 1),
        sampleRate: 8000,
        channels: 1,
        startSeconds: 12,
        referenceMs: 100000,
        gate: true
      },
      0
    );
    p.expire(2000);
    expect(segments(events)).toHaveLength(1);
    expect(
      Math.abs(segments(events)[0].audio.length - 16000)
    ).toBeLessThanOrEqual(1);
  });
  it("deduplicates exact overlapping words only within a long transmission", () => {
    expect(
      appendTranscript("Engine one, en route.", "En route. Highway 65.", true)
    ).toBe("Engine one, en route. Highway 65.");
    expect(appendTranscript("affirmative", "affirmative", true)).toBe(
      "affirmative affirmative"
    );
    expect(appendTranscript("en route", "en route", false)).toBe(
      "en route en route"
    );
  });
});

describe("inference queue and events", () => {
  const result: TranscriptionResult = {
    text: "Engine one en route",
    segments: [{text: "Engine one en route", startMs: 0, endMs: 500}],
    memoryBytes: 1024
  };
  const request = (id: string): TranscriptionRequest => ({
    id,
    receiver: {...receiver, id},
    startedAt: 1000,
    endedAt: 2000,
    durationMs: 1000,
    audioStartedAt: 1000,
    chunk: 0,
    overlapMs: 0,
    audio: new Float32Array(16000),
    prompt: ""
  });
  function setup() {
    const waiting: {
      resolve: (r: TranscriptionResult) => void;
      reject: (e: Error) => void;
    }[] = [];
    const provider: TranscriptionProvider = {
      initialize: vi.fn<TranscriptionProvider["initialize"]>(async () => ({
        engine: "simd-single" as const,
        threads: 1,
        initializationMs: 1,
        memoryBytes: 1024
      })),
      dispose: vi.fn<TranscriptionProvider["dispose"]>(async () => {}),
      transcribe: vi.fn<TranscriptionProvider["transcribe"]>(
        () =>
          new Promise<TranscriptionResult>((resolve, reject) =>
            waiting.push({resolve, reject})
          )
      )
    };
    const worker = {
      postMessage:
        vi.fn<(message: {type: string}, transfer?: Transferable[]) => void>(),
      terminate: vi.fn<() => void>(),
      onmessage: null,
      onerror: null
    };
    const controller = new TranscriptionController({
      config: config(),
      provider,
      workerFactory: () => worker as unknown as Worker
    });
    return {controller, provider, waiting, worker};
  }
  it("serializes isolated receivers, bounds overflow, and emits lifecycle events", async () => {
    const {controller: c, provider, waiting, worker} = setup();
    const events: TranscriptionEvent[] = [];
    c.onEvent((e) => events.push(e));
    await c.enable();
    const first = request("first");
    c.receive({type: "started", transmission: first});
    c.receive({type: "segment", request: first});
    c.receive({type: "ended", transmission: first, discarded: false});
    for (let i = 0; i < 10; i++) {
      c.enqueue(request(String(i)));
    }
    expect(c.getSnapshot().queueDepth).toBe(8);
    expect(c.getSnapshot().dropped).toBe(2);
    expect(provider.transcribe).toHaveBeenCalledTimes(1);
    waiting.shift()!.resolve(result);
    await vi.waitFor(() =>
      expect(provider.transcribe).toHaveBeenCalledTimes(2)
    );
    expect(
      c.getSnapshot().rows.find((r) => r.id === "first")?.receiver.id
    ).toBe("first");
    expect(events.map((e) => e.type)).toEqual(
      expect.arrayContaining([
        "model.loading",
        "model.ready",
        "transmission.started",
        "transmission.completed",
        "transcription.queued",
        "transcription.started",
        "transcription.completed",
        "transcription.dropped"
      ])
    );
    await c.disable();
    expect(worker.terminate).toHaveBeenCalled();
    expect(provider.dispose).toHaveBeenCalled();
    waiting.shift()!.resolve(result);
    await Promise.resolve();
    expect(c.getSnapshot().processed).toBe(1);
    expect(c.getSnapshot().queueDepth).toBe(0);
  });
  it("recovers a provider failure and reinitializes before the next receiver", async () => {
    const {controller: c, provider, waiting} = setup();
    await c.enable();
    c.enqueue(request("bad"));
    c.enqueue(request("good"));
    waiting.shift()!.reject(Error("native failed"));
    await vi.waitFor(() =>
      expect(provider.initialize).toHaveBeenCalledTimes(2)
    );
    waiting.shift()!.resolve(result);
    await vi.waitFor(() => expect(c.getSnapshot().processed).toBe(1));
    expect(c.getSnapshot().failed).toBe(1);
    expect(c.getSnapshot().rows[0].status).toBe("failed");
    await c.dispose();
  });
  it("keeps PCM out of history and public events, including dropped and benchmark requests", async () => {
    const {controller: c, waiting} = setup();
    const events: TranscriptionEvent[] = [];
    c.onEvent((e) => events.push(e));
    await c.enable();
    const tx = request("private-pcm");
    c.receive({type: "started", transmission: tx});
    c.enqueue(tx);
    c.receive({type: "ended", transmission: tx, discarded: false});
    for (let i = 0; i < 10; i++) {
      c.enqueue(request(`overflow-${i}`));
    }
    expect(
      c.getSnapshot().rows.every((r) => !("audio" in r) && !("prompt" in r))
    ).toBe(true);
    expect(
      events.every((e) => !e.transmission || !("audio" in e.transmission))
    ).toBe(true);
    waiting.shift()!.resolve(result);
    await vi.waitFor(() => expect(c.getSnapshot().processed).toBe(1));
    expect(() => structuredClone(c.getSnapshot().rows)).not.toThrow();
    await c.dispose();
  });
  it("bounds the preparation-worker transport without blocking the radio", async () => {
    const {controller: c, worker} = setup();
    await c.enable();
    for (let n = 0; n < 130; n++) {
      c.pushAudio({
        epoch: "one",
        streamId: "one",
        receiver,
        samples: new Float32Array(160),
        sampleRate: 16000,
        channels: 1,
        startSeconds: n * 0.01,
        referenceMs: 0,
        gate: true
      });
    }
    expect(c.getSnapshot().inputDrops).toBe(2);
    expect(
      worker.postMessage.mock.calls.filter(
        ([message]) => message.type === "audio"
      )
    ).toHaveLength(128);
    await c.dispose();
    expect(c.getSnapshot().runtime).toBeUndefined();
  });
  it("switches models by disposing the old context and retains English provider isolation", async () => {
    const {controller: c, provider} = setup();
    await c.enable();
    await c.configure({...config(), model: "tiny.en-q5_1"});
    expect(provider.dispose).toHaveBeenCalledTimes(1);
    expect(provider.initialize).toHaveBeenCalledTimes(2);
    expect(c.getConfig().model).toBe("tiny.en-q5_1");
    await c.dispose();
  });
  it("retains newly received old-dated replay results when the display is full", async () => {
    const {controller: c} = setup();
    await c.enable();
    for (let i = 0; i < 205; i++) {
      c.enqueue({...request(String(i)), startedAt: 1000000 - i * 1000});
    }
    expect(c.getSnapshot().rows).toHaveLength(200);
    expect(c.getSnapshot().rows.some((r) => r.id === "204")).toBe(true);
    expect(c.getSnapshot().rows.some((r) => r.id === "9")).toBe(false);
    expect(c.getSnapshot().rows.some((r) => r.id === "0")).toBe(true);
    await c.dispose();
  });
  it("does not restore stale rows after manual deletion", async () => {
    let resolve!: (rows: TransmissionTranscript[]) => void;
    const history = {
      load: () =>
        new Promise<TransmissionTranscript[]>((r) => {
          resolve = r;
        }),
      clear: vi.fn<() => Promise<void>>(async () => {})
    } as unknown as TranscriptHistory;
    const c = new TranscriptionController({
      config: {...config(), persist: true},
      history
    });
    const pending = c.restoreHistory();
    await c.clearHistory();
    resolve([
      {...request("old"), text: "stale"} as unknown as TransmissionTranscript
    ]);
    await pending;
    expect(c.getSnapshot().rows).toEqual([]);
    await c.dispose();
  });
  it("selects saved history by save order before displaying RF chronology", async () => {
    const oldDate = {
      ...request("recently-saved-replay"),
      startedAt: 1,
      status: "completed"
    } as unknown as TransmissionTranscript;
    const others = Array.from({length: 205}, (_, i) => ({
      ...oldDate,
      id: String(i),
      startedAt: 1000000 + i
    }));
    const history = {
      load: async () => [oldDate, ...others]
    } as unknown as TranscriptHistory;
    const c = new TranscriptionController({
      config: {...config(), persist: true},
      history
    });
    await c.restoreHistory();
    expect(c.getSnapshot().rows).toHaveLength(200);
    expect(c.getSnapshot().rows[0].id).toBe(oldDate.id);
    await c.dispose();
  });
});

it("expires text history by save time, and limits storage and row count", () => {
  const rows: StoredTranscript[] = [1, 2, 3].map((n) => ({
    id: String(n),
    savedAt: n * 3600000,
    bytes: 600000,
    transcript: {} as never
  }));
  expect(
    retainedTranscripts(
      rows,
      {retentionHours: 2, storageMb: 1},
      4 * 3600000
    ).map((r) => r.id)
  ).toEqual(["3"]);
  expect(
    retainedTranscripts(rows, {retentionHours: 1, storageMb: 10}, 5 * 3600000)
  ).toEqual([]);
  expect(() => validateTranscription({...config(), overlapMs: 30000})).toThrow(
    /transcription/i
  );
  expect(() => validateTranscription({...config(), model: "unknown"})).toThrow(
    /transcription/i
  );
  expect(() =>
    validateTranscription({...config(), model: "silero-v6.2.0"})
  ).toThrow(/transcription/i);
});

it("reports the secure-context requirement before attempting model verification", async () => {
  vi.stubGlobal("crypto", {});
  try {
    await expect(
      verifyModel(new ArrayBuffer(0), speechModel("tiny.en"))
    ).rejects.toThrow("HTTPS or localhost");
  } finally {
    vi.unstubAllGlobals();
  }
});

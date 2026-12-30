import {DmrVocoder} from "../wasm/dmr_voice";
import type {DmrCall, DmrEvent, VoiceInfo} from "../dmr/model";
import type {DecoderEvent} from "../types";
import {voicePcm} from "./voice-pcm";

interface Stream {
  call: DmrCall;
  codec?: DmrVocoder;
  next?: number;
  previous?: number | undefined;
}

export class VoiceTracker {
  private streams = new Map<number, Stream>();
  private calls: DmrCall[] = [];
  constructor(
    private fast: boolean,
    private retention: number,
    private limit: number
  ) {}
  private end(lane: number) {
    const stream = this.streams.get(lane);
    if (stream) {
      stream.call.End = true;
      stream.codec?.free();
      this.streams.delete(lane);
    }
  }
  receive(
    e: DmrEvent,
    v: VoiceInfo,
    raw: string | undefined,
    now: number,
    firstSample: number,
    frequency: number
  ): DecoderEvent | undefined {
    let s = this.streams.get(v.Lane);
    if (!s || s.call.ID !== v.ID) {
      this.end(v.Lane);
      const call = {
        ...v,
        frequency,
        start: e.At,
        last: e.At,
        slot: e.Slot,
        color: e.Color,
        bursts: 0,
        concealed: 0
      };
      s = {call};
      this.streams.set(v.Lane, s);
      this.calls.unshift(call);
    }
    Object.assign(s.call, v, {last: e.At, color: e.Color ?? s.call.color});
    if (v.End) {
      this.end(v.Lane);
      return;
    }
    if (!raw || v.Suppression || raw.length !== 54) {
      return;
    }
    s.call.bursts++;
    if (this.fast) {
      return;
    }
    const bytes = Uint8Array.from({length: 27}, (_, j) =>
      parseInt(raw.slice(2 * j, 2 * j + 2), 16)
    );
    const codec = (s.codec ??= new DmrVocoder());
    const pcm = codec.decode(bytes);
    const concealedFrames = codec.concealed - s.call.concealed;
    s.call.concealed = codec.concealed;
    // Each slot recurs every 60 ms. Reject clock jitter at burst edges,
    // but leave actual holes on the timeline if RF bursts were missed.
    const start = Math.round(e.At * 48000);
    const contiguous = s.next !== undefined && Math.abs(start - s.next) < 240;
    const startFrame = contiguous ? s.next! : start;
    const {samples, previous} = voicePcm(
      pcm,
      contiguous ? s.previous : undefined
    );
    s.previous = previous;
    s.next = startFrame + samples.length / 2;
    return {
      type: "audio",
      samples,
      sampleRate: 48000,
      channels: 2,
      firstSample,
      dmr: {
        id: v.ID,
        dmrSlot: v.Lane,
        group: v.Group,
        talkgroup: v.Target,
        frequency,
        startFrame,
        captureFrame: Math.round(now * 48000),
        concealedFrames
      }
    };
  }
  snapshot(now: number, end: boolean): DmrCall[] {
    for (const [lane, s] of this.streams) {
      if (end || now - s.call.last > 0.72) {
        this.end(lane);
      }
    }
    this.calls = this.calls
      .filter((c) => now - c.last < this.retention)
      .sort((a, b) => b.start - a.start)
      .slice(0, Math.min(60, this.limit));
    return this.calls.map((c) => ({...c}));
  }
  dispose(): void {
    for (const slot of this.streams.keys()) {
      this.end(slot);
    }
  }
}

import type {DecoderEvent} from "../types";
import type {DmrCall} from "../dmr/model";
import {isList, isRecord, finite} from "../json";
import {Channelizer} from "../wasm/dsp_core";
import {NxdnReceiver} from "../wasm/nxdn";
import {DmrVocoder} from "../wasm/dmr_voice";
import {voicePcm} from "../dsp/voice-pcm";
import {nxdnReceiver} from "./speech";
import type {NxdnBatch} from "./model";

interface NativeFrame {
  at: number;
  serial: number;
  ran: number;
  facch: number;
  errors: number;
  offset: number;
  voice: number[];
  header: {
    source: number;
    target: number;
    group: boolean;
    emergency: boolean;
    private: boolean;
    unsupported: boolean;
  } | null;
}

const integer = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number =>
  finite(v) && Number.isInteger(v) && v >= 0 && v <= max;
export const validFrame = (v: unknown): v is NativeFrame => {
  if (
    !isRecord(v) ||
    !integer(v.at) ||
    !integer(v.serial) ||
    !integer(v.ran, 63) ||
    !integer(v.facch, 2) ||
    !integer(v.errors, 2) ||
    (v.offset !== 0 && v.offset !== 1920) ||
    !isList(v.voice) ||
    ![0, 18, 36].includes(v.voice.length) ||
    !v.voice.every((b) => integer(b, 255)) ||
    (v.offset === 1920 && v.voice.length !== 18)
  ) {
    return false;
  }
  const h = v.header;
  if (h === null) {
    return v.voice.length === 0;
  }
  return (
    isRecord(h) &&
    (!v.voice.length || (!h.private && !h.unsupported && !v.errors)) &&
    integer(h.source, 65535) &&
    integer(h.target, 65535) &&
    typeof h.group === "boolean" &&
    typeof h.private === "boolean" &&
    typeof h.emergency === "boolean" &&
    typeof h.unsupported === "boolean"
  );
};

interface Stream {
  call: DmrCall;
  serial: number;
  codec?: DmrVocoder;
  previous?: number | undefined;
  next?: number;
}

export class NxdnLane {
  readonly front: Channelizer;
  readonly rx = new NxdnReceiver();
  private stream: Stream | undefined;
  constructor(
    readonly hz: number,
    private readonly index: number,
    center: number
  ) {
    this.front = new Channelizer(hz - center, 3100, 1201, 50);
  }
  finishCall(): void {
    if (this.stream) {
      this.stream.call.End = true;
      this.stream.codec?.free();
      this.stream = undefined;
    }
  }
  expire(now: number): void {
    if (this.stream && now - this.stream.call.last > 0.25) {
      this.finishCall();
    }
  }
  dispose(): void {
    this.finishCall();
    this.front.free();
    this.rx.free();
  }
  frames(data: Float32Array): NativeFrame[] {
    const result = this.rx.process(data);
    if (!result) {
      return [];
    }
    const frames: unknown = JSON.parse(result);
    if (!isList(frames) || !frames.every(validFrame)) {
      throw Error("Invalid NXDN WASM frame.");
    }
    return frames;
  }
  private begin(
    f: NativeFrame,
    at: number,
    batch: NxdnBatch,
    h: NonNullable<NativeFrame["header"]>
  ): Stream {
    this.finishCall();
    const call: DmrCall = {
      ID: f.serial * 16 + this.index,
      Lane: this.index,
      slot: 0,
      frequency: this.hz,
      Source: h.source,
      Target: h.target,
      Group: h.group,
      Emergency: h.emergency,
      End: false,
      color: f.ran,
      start: at,
      last: at,
      bursts: 0,
      concealed: 0
    };
    if (h.private) {
      call.Suppression = "privacy";
    } else if (h.unsupported) {
      call.Suppression = "unsupported";
    }
    batch.calls.unshift(call);
    this.stream = {call, serial: f.serial};
    return this.stream;
  }
  receive(
    f: NativeFrame,
    at: number,
    batch: NxdnBatch,
    firstSample: number,
    events: DecoderEvent[],
    speechEnabled: boolean
  ): void {
    if (!f.header) {
      this.finishCall();
      return;
    }
    const stream =
      this.stream?.serial === f.serial
        ? this.stream
        : this.begin(f, at, batch, f.header);
    const call = stream.call;
    call.last = at + 0.08;
    if (call.Suppression || !f.voice.length) {
      return;
    }
    batch.voice += f.voice.length / 9;
    call.bursts++;
    if (batch.fast) {
      return;
    }
    const codec = (stream.codec ??= new DmrVocoder());
    const pcm = codec.decode_slots(f.voice);
    const concealedFrames = codec.concealed - call.concealed;
    call.concealed = codec.concealed;
    const start = Math.round(at * 48000) + f.offset;
    const startFrame =
      stream.next !== undefined && Math.abs(stream.next - start) < 80
        ? stream.next
        : start;
    if (speechEnabled) {
      events.push({
        type: "speech-audio",
        samples: pcm,
        sampleRate: 8000,
        channels: 1,
        startSeconds: startFrame / 48000,
        streamId: String(call.ID),
        gate: true,
        receiver: nxdnReceiver(call, f.ran)
      });
    }
    const {samples, previous} = voicePcm(
      pcm,
      startFrame === stream.next ? stream.previous : undefined
    );
    stream.previous = previous;
    stream.next = startFrame + samples.length / 2;
    events.push({
      type: "audio",
      sampleRate: 48000,
      channels: 2,
      firstSample,
      samples,
      nxdn: {
        id: call.ID,
        dmrSlot: this.index,
        group: call.Group,
        talkgroup: call.Target,
        frequency: this.hz,
        captureFrame: Math.round(batch.seconds * 48000),
        startFrame,
        concealedFrames
      }
    });
  }
}

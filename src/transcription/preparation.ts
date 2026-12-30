import {SpeechResampler} from "./resampler";
import {TransmissionSegmenter, type SegmentEvent} from "./segmenter";
import type {SpeechAudio, SpeechReceiver, TranscriptionConfig} from "./types";

interface Stream {
  epoch: string;
  rate: number;
  channels: 1 | 2;
  expected: number;
  touched: number;
  receiver: SpeechReceiver;
  resampler: SpeechResampler;
  segmenter: TransmissionSegmenter;
}
/** All sample work runs in the preparation worker, never capture or inference. */
export class SpeechPreparation {
  private streams = new Map<string, Stream>();
  constructor(
    private config: TranscriptionConfig,
    private emit: (event: SegmentEvent) => void
  ) {}
  push(packet: SpeechAudio, now = performance.now()): void {
    if (this.config.receivers[packet.receiver.id]?.enabled === false) {
      return;
    }
    const key = `${packet.receiver.id}:${packet.streamId}`;
    let stream = this.streams.get(key);
    if (
      stream &&
      (stream.epoch !== packet.epoch ||
        stream.rate !== packet.sampleRate ||
        stream.channels !== packet.channels ||
        Math.abs(stream.expected - packet.startSeconds) > 2 / packet.sampleRate)
    ) {
      stream.segmenter.finish("input changed or samples missing");
      this.streams.delete(key);
      stream = undefined;
    }
    if (!stream) {
      // Bound virtual receivers and their 30-second PCM buffers too.
      if (this.streams.size >= 32) {
        const oldest = this.streams.keys().next().value!;
        this.streams.get(oldest)!.segmenter.finish("receiver capacity reached");
        this.streams.delete(oldest);
      }
      stream = {
        epoch: packet.epoch,
        rate: packet.sampleRate,
        channels: packet.channels,
        expected: packet.startSeconds,
        touched: now,
        receiver: packet.receiver,
        resampler: new SpeechResampler(packet.sampleRate, packet.channels),
        segmenter: new TransmissionSegmenter(
          this.config,
          packet.receiver,
          packet.referenceMs,
          this.emit
        )
      };
      this.streams.set(key, stream);
    }
    const samples = stream.resampler.process(packet.samples);
    stream.segmenter.setReceiver(packet.receiver);
    stream.segmenter.push(
      samples,
      packet.startSeconds - 47 / packet.sampleRate,
      packet.gate
    );
    stream.expected =
      packet.startSeconds +
      packet.samples.length / packet.channels / packet.sampleRate;
    stream.touched = now;
  }
  expire(now = performance.now()): void {
    // Digital voice supplies PCM only while a clear stream exists. End at its
    // last observed sample, rather than manufacturing an unobserved RF tail.
    for (const [key, s] of this.streams) {
      if (now - s.touched > this.config.postRollMs + this.config.hangMs + 250) {
        s.segmenter.finish("audio stream ended");
        this.streams.delete(key);
      }
    }
  }
  end(reason: string): void {
    for (const stream of this.streams.values()) {
      stream.segmenter.finish(reason);
    }
    this.streams.clear();
  }
}

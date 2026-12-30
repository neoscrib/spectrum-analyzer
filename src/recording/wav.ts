import type {Frame} from "../types";

export const PCM_RATE = 48000;
export const PCM_STRIDE = 4; // interleaved stereo, signed 16-bit little endian
export const PCM_BYTES = PCM_RATE * PCM_STRIDE;
export const WAV_LIMIT = 0xffffffff - 36;
export const wavHeader = (bytes: number): Uint8Array<ArrayBuffer> => {
  if (bytes > WAV_LIMIT) {
    throw Error("WAV exceeds the RIFF size limit.");
  }
  const header = new Uint8Array(44);
  const view = new DataView(header.buffer);
  const tag = (at: number, text: string) =>
    header.set(new TextEncoder().encode(text), at);
  tag(0, "RIFF");
  view.setUint32(4, 36 + bytes, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, PCM_RATE, true);
  view.setUint32(28, PCM_BYTES, true);
  view.setUint16(32, PCM_STRIDE, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, bytes, true);
  return header;
};

export const pcm16 = (samples: Float32Array): ArrayBuffer => {
  const view = new DataView(new ArrayBuffer(samples.length * 2));
  for (const [i, sample] of samples.entries()) {
    view.setInt16(
      i * 2,
      Math.max(-32768, Math.min(32767, Math.round(sample * 32768))),
      true
    );
  }
  return view.buffer;
};

// Digital voice bursts arrive after their RF timestamps. Keep a short tail
// for late vocoder output and sum simultaneous calls on the same timeline.
// Use the input sample clock even when the decoder produces no voice.
export class AudioTimeline {
  private inputSamples = 0;
  private end = 0;
  private written = 0;
  private ring?: Float32Array;
  constructor(
    private rate: number,
    digital: boolean,
    private seconds: number,
    private emit: (bytes: ArrayBuffer) => void
  ) {
    if (digital) {
      this.ring = new Float32Array(PCM_RATE * 4);
    }
  }
  push(frame: Pick<Frame, "samples" | "events">): void {
    this.inputSamples += frame.samples;
    const next = Math.round((this.inputSamples * PCM_RATE) / this.rate);
    if (!this.ring) {
      // These decoders produce consecutive stereo blocks, including squelch.
      let received = false;
      for (const event of frame.events) {
        if (event.type === "audio") {
          this.emit(pcm16(event.samples));
          received = true;
        }
      }
      if (!received && next > this.end) {
        this.emit(new ArrayBuffer((next - this.end) * PCM_STRIDE));
      }
    } else {
      const ring = this.ring;
      for (const event of frame.events) {
        if (event.type === "audio") {
          const stream = event.p25 ?? event.dmr ?? event.nxdn;
          if (!stream) {
            continue;
          }
          const offset = (next + stream.startFrame - stream.captureFrame) * 2;
          for (
            let i = Math.max(0, this.written * 2 - offset);
            i < event.samples.length &&
            offset + i < this.written * 2 + ring.length;
            i++
          ) {
            // oxlint-disable-next-line security/detect-object-injection -- The mix loop is bounded by the input sample count.
            ring[(offset + i) % ring.length]! += event.samples[i]!;
          }
        }
      }
      const final = this.seconds && next >= this.seconds * PCM_RATE;
      this.drain(final ? next : next - PCM_RATE);
    }
    this.end = next;
  }
  flush(): void {
    this.drain(this.end);
  }
  private drain(to: number) {
    if (!this.ring || to <= this.written) {
      return;
    }
    const block = new Float32Array((to - this.written) * 2);
    /* oxlint-disable security/detect-object-injection -- Drain PCM using numeric sample offsets modulo the ring length. */
    for (let i = 0; i < block.length; i++) {
      const at = (this.written * 2 + i) % this.ring.length;
      block[i] = this.ring[at]!;
      this.ring[at] = 0;
    }
    /* oxlint-enable security/detect-object-injection */
    this.written = to;
    this.emit(pcm16(block));
  }
}

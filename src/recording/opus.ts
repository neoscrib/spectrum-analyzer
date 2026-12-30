import type {RecordingSink} from "./model";
import {PCM_RATE, PCM_STRIDE} from "./wav";

const config: AudioEncoderConfig = {
  codec: "opus",
  sampleRate: PCM_RATE,
  numberOfChannels: 2,
  bitrate: 96000,
  bitrateMode: "constant",
  opus: {frameDuration: 20000, format: "opus"}
};
export const opusAvailable = async (): Promise<boolean> =>
  typeof AudioEncoder !== "undefined" &&
  (await AudioEncoder.isConfigSupported(config).catch(() => null))
    ?.supported === true;
export const OPUS_BYTES = 12200; // 50 CBR packets/s plus lacing and page headers

// RFC 3533. Pack whole packets on each page, never continued across pages.
const page = (
  packets: Uint8Array[],
  sequence: number,
  flags: number,
  granule: number,
  serial: number
) => {
  const segments: number[] = [];
  let size = 0;
  for (const packet of packets) {
    size += packet.length;
    let remaining = packet.length;
    while (remaining >= 255) {
      segments.push(255);
      remaining -= 255;
    }
    segments.push(remaining);
  }
  if (segments.length > 255) {
    throw Error("Too many Opus segments.");
  }
  const data = new Uint8Array(27 + segments.length + size);
  const view = new DataView(data.buffer);
  data.set([79, 103, 103, 83, 0, flags]); // OggS
  view.setBigUint64(6, BigInt(granule), true);
  view.setUint32(14, serial, true);
  view.setUint32(18, sequence, true);
  data[26] = segments.length;
  data.set(segments, 27);
  let at = 27 + segments.length;
  for (const packet of packets) {
    data.set(packet, at);
    at += packet.length;
  }
  let crc = 0;
  for (const b of data) {
    crc ^= b << 24;
    for (let i = 0; i < 8; i++) {
      crc = (crc << 1) ^ ((crc >>> 31) * 0x04c11db7);
    }
  }
  view.setUint32(22, crc >>> 0, true);
  return data;
};

// WebCodecs emits raw 20 ms packets. Stream ~0.5 s pages, retaining the last
// one to trim encoder padding at the exact sample count (RFC 7845, section 4).
export const opusSink = (sink: RecordingSink): RecordingSink => {
  const serial = crypto.getRandomValues(new Uint32Array(1))[0]!;
  let seq = 0;
  let frames = 0;
  let decoded = 0;
  let written = 0;
  let skip = 0;
  let ending = false;
  let failure: Error | undefined;
  const checkFailure = (): void => {
    if (failure) {
      throw failure;
    }
  };
  let pending = Promise.resolve();
  let packets: Uint8Array[] = [];
  const send = (parts: Uint8Array[], flags: number, end: number) => {
    const data = page(parts, seq++, flags, end, serial);
    written += data.length;
    pending = pending
      .then(() => {
        if (!failure) {
          return sink.write(data);
        }
      })
      .catch((e) => {
        failure =
          e instanceof Error ? e : Error("Opus recording failed", {cause: e});
      });
  };
  const encoder = new AudioEncoder({
    error: (e) => {
      failure =
        e instanceof Error ? e : Error("Opus recording failed", {cause: e});
    },
    output(chunk, metadata) {
      if (failure) {
        return;
      }
      try {
        if (!seq) {
          const description = metadata?.decoderConfig?.description;
          if (!description) {
            throw Error("Encoder did not provide the Opus header.");
          }
          const head = ArrayBuffer.isView(description)
            ? new Uint8Array(
                description.buffer,
                description.byteOffset,
                description.byteLength
              ).slice()
            : new Uint8Array(description);
          if (new TextDecoder().decode(head.subarray(0, 8)) !== "OpusHead") {
            throw Error("Invalid Opus header.");
          }
          skip = new DataView(head.buffer).getUint16(10, true);
          send([head], 2, 0);
          const vendor = new TextEncoder().encode("Spectrum SDR");
          const tags = new Uint8Array(16 + vendor.length);
          tags.set(new TextEncoder().encode("OpusTags"));
          tags[8] = vendor.length;
          tags.set(vendor, 12);
          send([tags], 0, 0);
        }
        if (ending && decoded >= frames + skip) {
          return;
        }
        if (packets.length === 25) {
          send(packets, 0, decoded);
          packets = [];
        }
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        packets.push(bytes);
        decoded += 960;
      } catch (e) {
        failure =
          e instanceof Error ? e : Error("Opus recording failed", {cause: e});
      }
    }
  });
  try {
    encoder.configure(config);
  } catch (e) {
    encoder.close();
    throw e;
  }
  const encode = (bytes: Uint8Array) => {
    const data = new AudioData({
      format: "s16",
      sampleRate: PCM_RATE,
      numberOfChannels: 2,
      numberOfFrames: bytes.length / PCM_STRIDE,
      timestamp: Math.round((frames * 1e6) / PCM_RATE),
      data: bytes as Uint8Array<ArrayBuffer>
    });
    try {
      encoder.encode(data);
    } finally {
      data.close();
    }
  };
  return {
    ...sink,
    async write(data) {
      await pending;
      checkFailure();
      if (encoder.encodeQueueSize > 256) {
        throw Error("Opus encoder could not keep up.");
      }
      encode(data);
      frames += data.length / PCM_STRIDE;
    },
    async close() {
      ending = true;
      encode(new Uint8Array(960 * PCM_STRIDE));
      await encoder.flush();
      checkFailure();
      if (decoded < frames + skip || !packets.length) {
        throw Error("Incomplete Opus stream.");
      }
      send(packets, 4, frames + skip);
      await pending;
      checkFailure();
      encoder.close();
      return sink.close();
    },
    async abort() {
      if (encoder.state !== "closed") {
        encoder.close();
      }
      await pending;
      await sink.abort();
    },
    saveMetadata: (text, info, bytes) =>
      sink.saveMetadata(text, info, bytes, written)
  };
};

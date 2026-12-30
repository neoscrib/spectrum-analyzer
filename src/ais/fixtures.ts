import reference from "./vectors.json" with {type: "json"};

export const aisVectors = reference.vectors;
export const crcX25 = (bytes: Uint8Array): number => {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
    }
  }
  return crc ^ 0xffff;
};
export const aisWireBits = (hex: string, corrupt = false): number[] => {
  const payload = Uint8Array.from(hex.match(/../g) ?? [], (b) =>
    parseInt(b, 16)
  );
  const crc = crcX25(payload);
  const bytes = [...payload, crc & 255, crc >>> 8];
  if (corrupt) {
    bytes[4]! ^= 4;
  }
  const stuffed: number[] = [];
  let ones = 0;
  for (const byte of bytes) {
    for (let b = 0; b < 8; b++) {
      const bit = (byte >>> b) & 1;
      stuffed.push(bit);
      ones = bit ? ones + 1 : 0;
      if (ones === 5) {
        stuffed.push(0);
        ones = 0;
      }
    }
  }
  const flag = [0, 1, 1, 1, 1, 1, 1, 0];
  return [
    ...Array.from({length: 24}, (_, i) => i & 1),
    ...flag,
    ...stuffed,
    ...flag
  ];
};
export interface AisFixtureOptions {
  sampleRate?: number;
  center?: number;
  seconds?: number;
  noise?: number;
  ppm?: number;
  offsetHz?: number;
  vectors?: {
    hex: string;
    channel: string;
    at: number;
    corrupt?: boolean;
    amplitude?: number;
    wireBits?: number[];
  }[];
}
/** Test-only receive waveform. Gaussian BT .4, h=.5 and independently
 * constructed NRZI/HDLC. This code never accesses a transmitter. */
export const createAisFixture = (
  options: AisFixtureOptions = {}
): Uint8Array<ArrayBuffer> => {
  const rate = options.sampleRate ?? 2400000;
  const center = options.center ?? 162000000;
  const seconds = options.seconds ?? 2;
  const baseRate = 96000;
  const count = Math.ceil(seconds * baseRate);
  const i = new Float32Array(count);
  const q = new Float32Array(count);
  const entries: NonNullable<AisFixtureOptions["vectors"]> =
    options.vectors ?? [
      ...aisVectors.slice(0, 11).map((v, index) => ({
        ...v,
        at: index === 4 ? 0.12 : 0.12 + index * 0.11,
        amplitude: 0.3,
        corrupt: false
      })),
      {
        ...aisVectors.find((v) => v.name === "unavailable-position")!,
        at: 1.5,
        amplitude: 0.3,
        corrupt: false
      },
      {...aisVectors[0]!, at: 1.72, amplitude: 0.3, corrupt: true}
    ];
  for (const [index, entry] of entries.entries()) {
    const wire = entry.wireBits ?? aisWireBits(entry.hex, entry.corrupt);
    const levels: number[] = [];
    let level = 1;
    for (const bit of wire) {
      if (!bit) {
        level = -level;
      }
      levels.push(level);
    }
    const baud = 9600 * (1 + (options.ppm ?? 0) * 1e-6);
    const sps = baseRate / baud;
    const sigma = (sps * Math.sqrt(Math.log(2))) / (2 * Math.PI * 0.4);
    const half = Math.ceil(1.5 * sps);
    const weights = Array.from({length: half * 2 + 1}, (_, n) =>
      Math.exp(-0.5 * ((n - half) / sigma) ** 2)
    );
    const sum = weights.reduce((a, b) => a + b);
    const taps = weights.map((v) => v / sum);
    const carrier =
      (entry.channel === "A" ? -25000 : 25000) +
      (options.offsetHz ?? (index % 2 ? 420 : -350));
    const begin = Math.round(entry.at * baseRate) + 0.37 * sps;
    const length = Math.ceil(levels.length * sps);
    const amplitude = entry.amplitude ?? 0.25;
    let phase = 0.61 + index * 0.37;
    for (let n = 0; n < length; n++) {
      let frequency = 0;
      for (let k = -half; k <= half; k++) {
        const bit = Math.floor((n + k) / sps);
        frequency +=
          taps[k + half]! *
          levels[Math.max(0, Math.min(levels.length - 1, bit))]!;
      }
      phase += (2 * Math.PI * (carrier + 2400 * frequency)) / baseRate;
      const at = Math.floor(begin + n);
      if (at >= count) {
        break;
      }
      const ramp = Math.min(1, n / sps, (length - 1 - n) / sps);
      /* oxlint-disable security/detect-object-injection -- Numeric sample position in the I/Q fixture. */
      i[at]! += amplitude * ramp * Math.cos(phase);
      q[at]! += amplitude * ramp * Math.sin(phase);
      /* oxlint-enable security/detect-object-injection */
    }
  }
  const out = new Uint8Array(Math.round(seconds * rate) * 2);
  const angle = (2 * Math.PI * (162000000 - center)) / rate;
  const cr = Math.cos(angle);
  const ci = Math.sin(angle);
  let re = 1;
  let im = 0;
  let rng = 0x9e3779b9;
  const random = () => {
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    return (rng >>> 0) / 4294967296 - 0.5;
  };
  const noise = options.noise ?? 0.015;
  for (let n = 0; n < out.length / 2; n++) {
    const at = (n * baseRate) / rate;
    const lo = Math.floor(at);
    const f = at - lo;
    /* oxlint-disable security/detect-object-injection -- Interpolate adjacent baseband samples. */
    const a = i[lo]! * (1 - f) + (i[lo + 1] ?? i[lo]!) * f;
    const b = q[lo]! * (1 - f) + (q[lo + 1] ?? q[lo]!) * f;
    /* oxlint-enable security/detect-object-injection */
    const ni = noise * (random() + random() + random() + random());
    const nq = noise * (random() + random() + random() + random());
    out[2 * n] = Math.max(
      0,
      Math.min(255, Math.round(127.5 + 128 * (a * re - b * im + ni)))
    );
    out[2 * n + 1] = Math.max(
      0,
      Math.min(255, Math.round(127.5 + 128 * (a * im + b * re + nq)))
    );
    const next = re * cr - im * ci;
    im = im * cr + re * ci;
    re = next;
    if ((n & 4095) === 4095) {
      const magnitude = Math.hypot(re, im);
      re /= magnitude;
      im /= magnitude;
    }
  }
  return out;
};
export class AisTestSignal {
  private iq = createAisFixture();
  private at = 0;
  private center = 162000000;
  process(center: number, count = 65536): Uint8Array<ArrayBuffer> {
    if (center !== this.center) {
      this.iq = createAisFixture({center});
      this.center = center;
      this.at = 0;
    }
    const out = new Uint8Array(count * 2);
    let copied = 0;
    while (copied < out.length) {
      const size = Math.min(out.length - copied, this.iq.length - this.at);
      out.set(this.iq.subarray(this.at, this.at + size), copied);
      copied += size;
      this.at = (this.at + size) % this.iq.length;
    }
    return out;
  }
}

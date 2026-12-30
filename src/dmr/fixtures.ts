import voice from "./voice.json";
import slots from "./signal.json";

// Synthetic 4800-symbol/s channel, generated from encoded CACH + DMR bursts.
// A raised cosine frequency transition keeps symbol centers at ±648/1944 Hz.
export class DmrSignal {
  private symbols: number[];
  constructor(withVoice: boolean | string[] = true) {
    const voiceSlots = () => {
      if (Array.isArray(withVoice)) {
        return withVoice;
      }
      if (withVoice) {
        return [...voice, ...slots];
      }
      return slots;
    };
    this.symbols = voiceSlots().flatMap((hex) =>
      Array.from(hex, (ch) => parseInt(ch, 16))
        .flatMap((n) => [n >> 2, n & 3])
        .map((n) => [648, 1944, -648, -1944].at(n)!)
    );
  }
  private at = 0;
  private phase = 0;
  process(
    center: number,
    count = 65536,
    carrier = 438500000
  ): Uint8Array<ArrayBuffer> {
    const offset = carrier - center;
    const iq = new Uint8Array(count * 2);
    for (let n = 0; n < count; n++, this.at++) {
      const i = Math.floor(this.at / 500) % this.symbols.length;
      const a = this.symbols.at(i)!;
      const b = this.symbols[(i + 1) % this.symbols.length]!;
      const hz =
        a + (b - a) * (0.5 - 0.5 * Math.cos((Math.PI * (this.at % 500)) / 500));
      this.phase += ((offset + hz) * Math.PI) / 1200000;
      iq[n * 2] = Math.round(127.5 + 94 * Math.cos(this.phase));
      iq[n * 2 + 1] = Math.round(127.5 + 94 * Math.sin(this.phase));
    }
    return iq;
  }
}

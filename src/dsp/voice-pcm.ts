// Linear interpolation from 8 kHz vocoder output to the mixer's stereo clock.
// Carry the last sample only across contiguous bursts of the same call.
export const voicePcm = (
  pcm: Float32Array,
  previous?: number
): {samples: Float32Array<ArrayBuffer>; previous: number | undefined} => {
  const samples = new Float32Array(pcm.length * 12);
  let at = 0;
  for (const value of pcm) {
    const from = previous ?? value;
    for (let i = 1; i <= 6; i++) {
      const v = from + ((value - from) * i) / 6;
      samples[at++] = v;
      samples[at++] = v;
    }
    previous = value;
  }
  return {samples, previous};
};

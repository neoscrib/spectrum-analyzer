import type {SpeechReceiver} from "./types";

export const sourceRadioLabel = (r: SpeechReceiver): string => {
  if (r.sourceRadioId === undefined) {
    return "";
  }
  const alias = r.sourceRadioAlias ? " (" + r.sourceRadioAlias + ")" : "";
  return "Radio " + r.sourceRadioId + alias;
};

/** Overlap is only removed within the same logical transmission. Require at
 * least two exact words: a single repeated radio word may be intentional. */
export const appendTranscript = (
  previous: string,
  next: string,
  overlap: boolean
): string => {
  const a = previous.trim().split(/\s+/);
  const b = next.trim().split(/\s+/);
  if (!previous.trim()) {
    return next.trim();
  }
  const normalized = (s: string) =>
    s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (overlap) {
    for (let n = Math.min(50, a.length, b.length); n >= 2; n--) {
      if (
        a
          .slice(-n)
          .every((word, i) => normalized(word) === normalized(b.at(i)!))
      ) {
        return [...a, ...b.slice(n)].join(" ");
      }
    }
  }
  return `${previous.trim()} ${next.trim()}`.trim();
};

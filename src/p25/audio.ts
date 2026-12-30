import {own} from "../own";

export interface P25Mix {
  muted: number[];
  solo: number | null;
  gains: Record<number, number>;
  pans: Record<number, number>;
}
export const DEFAULT_P25_MIX: P25Mix = {
  muted: [],
  solo: null,
  gains: {},
  pans: {}
};
export const audibleTalkgroup = (talkgroup: number, mix: P25Mix): boolean => {
  return (
    !mix.muted.includes(talkgroup) &&
    (mix.solo === null || mix.solo === talkgroup) &&
    (own(mix.gains, talkgroup) ?? 1) > 0
  );
};

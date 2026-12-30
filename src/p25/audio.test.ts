import {expect, it} from "vitest";
import {DEFAULT_P25_MIX, audibleTalkgroup} from "./audio";

it("honors mute, solo and zero gain when deciding which talkgroups need audio", () => {
  const mix = {...DEFAULT_P25_MIX, solo: 12};
  expect(audibleTalkgroup(12, mix)).toBe(true);
  expect(audibleTalkgroup(13, mix)).toBe(false);
  expect(audibleTalkgroup(12, {...mix, muted: [12]})).toBe(false);
  expect(audibleTalkgroup(12, {...mix, gains: {12: 0}})).toBe(false);
});

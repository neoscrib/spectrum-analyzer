import { expect, it } from "vitest";
import { encryptionLabel, resolveRecentCallEncryption } from "./encryption";
import type { ActiveCall, P25Event } from "./model";

const event = (
  callId: number | undefined,
  encrypted: boolean | null,
  kind = "grant",
) =>
  ({
    callId,
    encrypted,
    kind,
    talkgroup: 6620,
    frequency: 852750000,
  }) as P25Event;
const call = (callId: number, encrypted: boolean | null) =>
  ({ callId, encrypted }) as ActiveCall;

it("labels confirmed clear traffic as unencrypted and keeps unconfirmed traffic pending", () => {
  expect([false, true, null].map(encryptionLabel)).toEqual([
    "Unencrypted",
    "Encrypted",
    "Pending",
  ]);
});
it("fills omitted grant information from decoded voice on the same call", () => {
  const history = [event(1, false, "voice"), event(1, null)];
  expect(
    resolveRecentCallEncryption(history, []).map((e) => e.encrypted),
  ).toEqual([false, false]);
  expect(history[1].encrypted).toBeNull();
});
it("uses active-call evidence even before another voice event arrives", () => {
  expect(
    resolveRecentCallEncryption([event(1, null)], [call(1, false)])[0]
      .encrypted,
  ).toBe(false);
});
it("keeps different calls and TDMA slots separate, even with the same talkgroup and frequency", () => {
  const result = resolveRecentCallEncryption(
    [event(3, null), event(2, true), event(1, false, "voice"), event(1, null)],
    [],
  );
  expect(result.map((e) => e.encrypted)).toEqual([null, true, false, false]);
});
it("does not rewrite explicitly signaled encryption or legacy rows without a call ID", () => {
  const result = resolveRecentCallEncryption(
    [event(1, true), event(1, false), event(undefined, null)],
    [call(1, true)],
  );
  expect(result.map((e) => e.encrypted)).toEqual([true, false, null]);
});
it("does not infer plaintext after the decoder loses encryption confirmation", () => {
  const history = [event(1, null), event(1, false, "voice")];
  expect(
    resolveRecentCallEncryption(history, [call(1, null)])[0].encrypted,
  ).toBeNull();
  expect(
    resolveRecentCallEncryption([event(1, null, "voice"), ...history], [])[1]
      .encrypted,
  ).toBeNull();
});

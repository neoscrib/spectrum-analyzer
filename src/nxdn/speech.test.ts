import {expect, it} from "vitest";
import {
  nxdnReceiver,
  selectedNxdnReceiver,
  type NxdnSpeechPreferences
} from "./speech";

const prefs: NxdnSpeechPreferences = {
  defaultListen: false,
  listen: {42: true},
  privateCalls: true,
  names: {42: "Dispatch"},
  radios: {"42": "Base", "1001": "Unit A"}
};
const call = {
  ID: 17,
  Target: 42,
  Source: 1001,
  Group: true,
  Emergency: false,
  End: false,
  frequency: 438500000,
  start: 0,
  last: 1,
  slot: 0,
  Lane: 1,
  bursts: 2,
  concealed: 0
};
it("follows the talkgroup across frequencies within one RAN and keeps radio aliases distinct", () => {
  const receiver = nxdnReceiver(call, 0);
  expect(nxdnReceiver({...call, frequency: 438512500}, 0).id).toBe(receiver.id);
  expect(nxdnReceiver(call, 1).id).not.toBe(receiver.id);
  expect(selectedNxdnReceiver(receiver, prefs)).toMatchObject({
    id: "nxdn:0:tg:42",
    label: "Dispatch · Talkgroup 42 · RAN 0",
    talkgroup: 42,
    ran: 0,
    sourceRadioId: 1001,
    sourceRadioAlias: "Unit A"
  });
  expect(
    selectedNxdnReceiver(receiver, {...prefs, listen: {}})
  ).toBeUndefined();
  expect(
    selectedNxdnReceiver(receiver, {
      ...prefs,
      defaultListen: true,
      listen: {42: false}
    })
  ).toBeUndefined();
});
it("keys individual calls by their destination and honors their own listen policy", () => {
  const receiver = nxdnReceiver({...call, Group: false}, 6);
  expect(receiver.talkgroup).toBeUndefined();
  expect(selectedNxdnReceiver(receiver, prefs)).toMatchObject({
    id: "nxdn:6:unit:42",
    destinationRadioId: 42,
    label: "Base · Individual 42 · RAN 6"
  });
  expect(
    selectedNxdnReceiver(receiver, {...prefs, privateCalls: false})
  ).toBeUndefined();
});

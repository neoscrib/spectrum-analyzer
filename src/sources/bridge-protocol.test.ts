import {expect, it} from "vitest";
import {
  bridgeMessage,
  bridgeReceivers,
  configuration,
  checkedInfo
} from "./bridge-protocol";
import {sourceDefaults} from "./model";

const info = sourceDefaults("spyserver");

it("accepts the command envelope with or without a result tag", () => {
  for (const type of ["result", undefined]) {
    expect(
      bridgeMessage(JSON.stringify({id: 7, type, result: true}))
    ).toMatchObject({type: "response", id: 7, result: true});
  }
  expect(bridgeMessage(JSON.stringify({type: "info", info}))).toEqual({
    type: "info",
    info: {...info, transport: "WebSocket"}
  });
});

it("rejects oversized or malformed responses and preserves upstream errors", () => {
  expect(() => bridgeMessage(" ".repeat(32769))).toThrow(/too large/);
  expect(() => bridgeMessage('{"id":1,"error":{}}')).toThrow(/error response/);
  expect(() => bridgeMessage("null")).toThrow(/response/);
  expect(() => bridgeMessage('{"id":"7"}')).toThrow(/command ID/);
  expect(() => bridgeMessage('{"type":"error","error":"offline"}')).toThrow(
    "offline"
  );
});

it.each([
  {gain: null},
  {sampleRates: [2400000, null]},
  {format: "s8"},
  {canControl: "false"},
  {frequencyRanges: [[10, 1]]},
  {center: Infinity},
  {usableBandwidthHz: info.nativeRate + 1}
])("checks capability updates before accepting them (%j)", (invalid) => {
  expect(() => checkedInfo({...info, ...invalid})).toThrow(/capabilities/);
});

it("requires a generation representable in the IQ header", () => {
  for (const generation of [null, -1, 1.5, 2 ** 32, "2"]) {
    expect(() => configuration({generation, info})).toThrow(/generation/);
  }
  expect(configuration({generation: 0xffffffff, info}).generation).toBe(
    0xffffffff
  );
});

it("keeps only validated bridge device descriptors", () => {
  const device = {label: "Test radio", args: "driver=test"};
  expect(bridgeReceivers([{...device, extra: 1}])).toEqual([device]);
  expect(() => bridgeReceivers([null])).toThrow(/device list/);
  expect(() => bridgeReceivers([device, {label: "no args"}])).toThrow(
    /device list/
  );
});

import {required} from "../required.ts";
import {it, expect} from "vitest";
import {defaults, validateSettings} from "../model";
import {captureMetadata} from "../recording/model";
import {inspectIqReplay} from "../recording/replay";
import {
  History,
  eventLabel,
  dmrDefaults,
  groupFleet,
  observation,
  validateDmr
} from "./model";
import {canExport} from "./export";
import {freq, epoch, message, o} from "./model.fixture";

it("withholds unverified, uncertain, malformed or unidentified reports", () => {
  for (const e of [
    {State: "protected"},
    {State: "rejected"},
    {Header: undefined},
    {App: {...message.App!, Confidence: "probable" as const}},
    {App: {...message.App!, Position: {Lat: 91, Lon: 0}}},
    {App: {...message.App!, Position: {Lat: 0, Lon: NaN}}}
  ]) {
    expect(observation({...message, ...e}, freq)).toBeUndefined();
  }
  expect(o.receivedUTC).toEqual("2026-12-01T00:00:02.248Z");
  expect(o.positionUTC).toBeUndefined();
  expect(o.speed).toBe(0);
  expect(o.heading).toBe(0);
  expect(o.accuracy).toBeUndefined();
  expect(observation(message, freq)?.receivedUTC).toBeUndefined();
});

it("counts privacy, protection and unsupported bursts independently", () => {
  const h = new History(dmrDefaults, freq);
  for (const State of [
    "protected",
    "privacy",
    "privacy",
    "unsupported",
    "unsupported",
    "unsupported",
    "clear"
  ]) {
    h.add({...message, State});
    expect(observation({...message, State}, freq)).toBeUndefined();
    expect(canExport({...message, State}, epoch)).toBe(false);
  }
  expect(h).toMatchObject({
    privacy: 2,
    protected: 1,
    unsupported: 3,
    bursts: 7
  });
  expect(
    ["privacy", "protected", "unsupported", "clear"].map(eventLabel)
  ).toEqual(["Privacy indicated", "Protected", "Unsupported", "Unencrypted"]);
});

it("groups independent trails, drops time regressions and expires on the sample clock", () => {
  const first = {...o, positionUTC: epoch};
  const second = {
    ...first,
    at: 3,
    lat: 45,
    positionUTC: "2026-12-01T00:00:01Z"
  };
  const old = {...first, at: 4};
  const another = {...o, id: "45", at: 5};
  const data = [first, second, old, another];
  const fleet = groupFleet(data, 6, dmrDefaults);
  expect(fleet.map((f) => f.latest)).toEqual([second, another]);
  expect(required(fleet[0]).trail).toEqual([first, second]);
  expect(required(fleet[0]).stale).toBe(false);
  expect(groupFleet(data, 62, dmrDefaults).map((f) => f.stale)).toEqual([
    true,
    false
  ]);
  expect(groupFleet(data, 605, dmrDefaults)).toEqual([]);
  expect(
    required(
      groupFleet(
        [{...first, positionUTC: "2026-11-30T23:00:00Z"}],
        4,
        dmrDefaults
      )[0]
    ).stale
  ).toBe(true);
  expect(
    required(groupFleet([{...first, elapsedCode: 2}], 4, dmrDefaults)[0]).stale
  ).toBe(true);
});

it("bounds both histories even across a long replay and large IP packets", () => {
  const h = new History({...dmrDefaults, limit: 32}, freq);
  for (let n = 0; n < 100000; n++) {
    h.add({...message, At: n * 0.03});
  }
  expect(h.events).toHaveLength(32);
  expect(h.observations).toHaveLength(32);
  expect(h.bursts).toBe(100000);
  for (let i = 0; i < 40; i++) {
    h.add({...message, At: 3000 + i, IP: "45".repeat(65535)});
  }
  expect(h.events).toHaveLength(16);
  h.trim(4000);
  expect(h.events).toEqual([]);
  expect(h.observations).toEqual([]);
});

it("validates settings and restores off-center channels from SigMF", async () => {
  const s = {
    ...defaults,
    decoder: "dmr" as const,
    center: 438400000,
    channel: freq,
    bandwidth: 12500
  };
  validateSettings(s);
  for (const bad of [
    {limit: 0},
    {receiver: {lat: 90, lon: 1}},
    {network: 255},
    {retention: 10},
    {stale: 0},
    {groupNetwork: 2}
  ]) {
    expect(() => validateDmr({...dmrDefaults, ...bad})).toThrow(
      /coordinates|radio network|stale interval/i
    );
  }
  const file = new File([new Uint8Array(100)], "test.cu8");
  const meta = captureMetadata(
    {settings: s, source: "test", startedAt: epoch, filename: file.name},
    100,
    "test"
  );
  const got = await inspectIqReplay(file, new File([meta], "test.sigmf-meta"), {
    ...s,
    channel: 100e6
  });
  expect(got.settings.channel).toEqual(freq);
  expect(got.source.referenceTime).toBe(epoch);
  await expect(
    inspectIqReplay(file, undefined, {...s, sampleRate: 1000000})
  ).rejects.toThrow(/CU8 recordings/i);
});

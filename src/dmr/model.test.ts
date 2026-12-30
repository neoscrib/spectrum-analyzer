import {describe, it, expect} from "vitest";
import {defaults, validateSettings} from "../model";
import {captureMetadata} from "../recording/model";
import {inspectIqReplay} from "../recording/replay";
import {
  History,
  eventLabel,
  dmrDefaults,
  groupFleet,
  observation,
  validateDmr,
  type DmrEvent,
  type DmrBatch
} from "./model";
import {diagnostics, geojson, pcap, canExport} from "./export";
const freq = 438500000;
const epoch = "2026-12-01T00:00:00.123456Z";
const message: DmrEvent = {
  At: 2.125,
  Slot: 2,
  Color: 4,
  Burst: "Rate 1/2",
  State: "verified",
  Errors: 1,
  SyncDistance: 0,
  Header: {
    Format: "Confirmed",
    SAP: 4,
    Service: "IP",
    Source: 25,
    Destination: 42,
    Group: false,
    Blocks: 4
  },
  App: {
    Protocol: "LRRP",
    Confidence: "confirmed",
    Evidence: "document",
    Message: "Report",
    Position: {Lat: 44.2, Lon: -91.5, Heading: 0, Speed: 0}
  },
  Transport: {Kind: "IPv4", Integrity: "IPv4 checksum valid"},
  IP: "45000014000000004000a7a50c0000190c00002a"
};
const o = observation(message, freq, epoch)!;
const batch: DmrBatch = {
  referenceTime: epoch,
  frequency: freq,
  source: "replay",
  events: [message],
  observations: [o],
  processingMs: 40,
  bursts: 10,
  packets: 1,
  rejected: 0,
  protected: 0,
  privacy: 0,
  unsupported: 0,
  seconds: 3
};
describe("DMR telemetry", () => {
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
    expect(fleet[0].trail).toEqual([first, second]);
    expect(fleet[0].stale).toBe(false);
    expect(groupFleet(data, 62, dmrDefaults).map((f) => f.stale)).toEqual([
      true,
      false
    ]);
    expect(groupFleet(data, 605, dmrDefaults)).toEqual([]);
    expect(
      groupFleet(
        [{...first, positionUTC: "2026-11-30T23:00:00Z"}],
        4,
        dmrDefaults
      )[0].stale
    ).toBe(true);
    expect(
      groupFleet([{...first, elapsedCode: 2}], 4, dmrDefaults)[0].stale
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
  it("exports GeoJSON in longitude, latitude order, keeping source and receive times separate", () => {
    const f = geojson([o], {"25": "Van"}).features[0];
    expect(f.geometry.coordinates).toEqual([-91.5, 44.2]);
    expect(f.properties).toMatchObject({
      label: "Van",
      validated: true,
      id: "25",
      slot: 2,
      protocol: "LRRP",
      frequency: freq
    });
    expect(diagnostics(batch).events[0]).not.toHaveProperty("IP");
  });
  it("writes only complete IP at capture time with microsecond precision", async () => {
    expect(canExport(message)).toBe(false);
    expect(canExport({...message, IP: undefined}, epoch)).toBe(false);
    expect(() => pcap({...batch, referenceTime: undefined})).toThrow(
      /IPv4 packets/i
    );
    const data = await pcap({
      ...batch,
      events: [
        message,
        {...message, State: "IP fragment"},
        {...message, State: "protected"}
      ]
    }).arrayBuffer();
    const read = (at: number) => new DataView(data).getUint32(at, true);
    expect(data.byteLength).toBe(60);
    expect([read(0), read(16), read(20)]).toEqual([0xa1b2c3d4, 65535, 101]);
    expect(read(24)).toEqual(Math.floor(Date.parse(epoch) / 1000) + 2);
    expect(read(28)).toEqual(248456);
    expect(read(32)).toBe(20);
    expect(new Uint8Array(data)[40]).toBe(0x45);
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
    const got = await inspectIqReplay(
      file,
      new File([meta], "test.sigmf-meta"),
      {...s, channel: 100e6}
    );
    expect(got.settings.channel).toEqual(freq);
    expect(got.source.referenceTime).toBe(epoch);
    await expect(
      inspectIqReplay(file, undefined, {...s, sampleRate: 1000000})
    ).rejects.toThrow(/CU8 recordings/i);
  });
});

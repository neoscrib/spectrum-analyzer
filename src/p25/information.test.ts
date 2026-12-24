import { describe, expect, it } from "vitest";
import {
  emptyInformation,
  opcodeKey,
  sortAnnouncements,
  updateInformation,
} from "./information";
import type { P25Event } from "./model";

function broadcast(
  opcode: number,
  message: string,
  time = 1,
  mfid = 0,
): P25Event {
  return {
    kind: "control",
    frequency: 853075000,
    talkgroup: 0,
    source: 0,
    channel: 0,
    encrypted: null,
    message,
    nac: 0x40c,
    system: 0,
    wacn: 0,
    rfss: 0,
    site: 0,
    members: [],
    corrections: 0,
    time,
    control: { opcode, mfid, text: message },
  };
}
describe("P25 Trunking control-channel information", () => {
  it("folds repeated broadcasts without letting voice grants crowd them out", () => {
    const network = broadcast(0x3b, "network"),
      site = broadcast(0x3a, "site");
    const first = updateInformation(emptyInformation(), [network, site]);
    const next = updateInformation(first, [
      broadcast(0, "voice grant"),
      broadcast(0x3b, "network", 7),
    ]);
    expect(next.announcements).toHaveLength(2);
    expect(next.announcements[0]).toMatchObject({
      count: 2,
      event: { time: 7, message: "network" },
    });
    expect(first.announcements[0].event).toBe(site);
    expect(first.announcements[1].count).toBe(1);
  });
  it("bounds broadcast history independently of the native system summary", () => {
    const bsi = broadcast(0x0b, "BSI", 1, 0x90);
    bsi.control!.station = {
      callsign: "",
      valid: true,
      channel: 331,
      frequency: 853075000,
    };
    const state = updateInformation(emptyInformation(), [
      bsi,
      ...Array.from({ length: 100 }, (_, i) =>
        broadcast(0x3c, `neighbor ${i}`, i + 2),
      ),
    ]);
    expect(state.announcements).toHaveLength(24);
    expect(state.announcements[0].event.message).toBe("neighbor 99");
    expect(
      updateInformation(state, [broadcast(0x3b, "other vendor", 200, 0xa4)]),
    ).toEqual(state);
  });
  it("sorts numerically by opcode and keeps payload variants stable when they repeat", () => {
    const state = updateInformation(emptyInformation(), [
      broadcast(0x3c, "neighbor B"),
      broadcast(0x3a, "site"),
      broadcast(0x0b, "station", 1, 0x90),
      broadcast(0x3c, "neighbor A"),
    ]);
    const sorted = sortAnnouncements(state.announcements);
    expect(sorted.map((a) => a.event.control!.opcode)).toEqual([
      0x0b, 0x3a, 0x3c, 0x3c,
    ]);
    expect(sorted.map((a) => a.event.message)).toEqual([
      "station",
      "site",
      "neighbor A",
      "neighbor B",
    ]);
    const repeated = updateInformation(state, [
      broadcast(0x3c, "neighbor B", 5),
    ]);
    expect(sortAnnouncements(repeated.announcements).map((a) => a.key)).toEqual(
      sorted.map((a) => a.key),
    );
    expect(sortAnnouncements(repeated.announcements)[3].count).toBe(2);
  });
  it("tracks heartbeat receipt times per opcode, including different payloads", () => {
    const first = updateInformation(
      emptyInformation(),
      [broadcast(0x3c, "neighbor A"), broadcast(0x3a, "site")],
      1000,
    );
    const next = updateInformation(
      first,
      [broadcast(0x3c, "neighbor B", 99)],
      1500,
    );
    expect(next.lastSeenByOpcode).toEqual({ "0:60": 1500, "0:58": 1000 });
    expect(first.lastSeenByOpcode[opcodeKey({ opcode: 0x3c, mfid: 0 })]).toBe(
      1000,
    );
    expect(
      updateInformation(next, [broadcast(0, "voice grant")], 2000)
        .lastSeenByOpcode,
    ).toEqual(next.lastSeenByOpcode);
    expect(emptyInformation().lastSeenByOpcode).toEqual({});
  });
});

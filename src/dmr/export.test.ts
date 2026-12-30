import {required} from "../required.ts";
import {it, expect} from "vitest";
import {diagnostics, geojson, pcap, canExport} from "./export";
import {freq, epoch, message, o, batch} from "./model.fixture";

it("exports GeoJSON in longitude, latitude order, keeping source and receive times separate", () => {
  const f = required(geojson([o], {"25": "Van"}).features[0]);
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

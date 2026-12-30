import {expect, it} from "vitest";
import {openHackrf} from "./hackrf";
import {hackrf} from "./sources.fixture";

it("configures HackRF receive requests and converts every signed 8-bit value exactly", async () => {
  const {device, commands, usb} = hackrf();
  const source = await openHackrf(usb);
  await source.configure({center: 5123456789, gain: 26, ppm: 0});
  const rate = commands.find((c) => c.request === 6)!.bytes;
  expect(new DataView(rate.buffer).getUint32(0, true)).toBe(2400000);
  expect(new DataView(rate.buffer).getUint32(4, true)).toBe(1);
  const tune = commands.find((c) => c.request === 16)!.bytes;
  expect(new DataView(tune.buffer).getUint32(0, true)).toBe(5123);
  expect(new DataView(tune.buffer).getUint32(4, true)).toBe(456789);
  expect(
    commands
      .filter((c) => c.direction === "in" && [19, 20].includes(c.request))
      .map((c) => [c.request, c.index])
  ).toEqual([
    [19, 24],
    [20, 2]
  ]);
  expect(commands.filter((c) => c.request === 1).map((c) => c.value)).toEqual([
    0, 1
  ]);
  expect(
    commands
      .filter((c) => c.request === 17 || c.request === 23)
      .every((c) => c.value === 0)
  ).toBe(true);
  const data = new Uint8Array((await source.readSamples(128)).data);
  expect([...data]).toEqual(
    Array.from({length: 256}, (_, i) => (i + 128) % 256)
  );
  await source.close();
  await source.close();
  expect(commands.filter((c) => c.request === 1).map((c) => c.value)).toEqual([
    0, 1, 0
  ]);
  expect(device.close).toHaveBeenCalledOnce();
});

it("rejects unsupported controls, failed gain requests and short HackRF samples", async () => {
  const {device, usb} = hackrf();
  const source = await openHackrf(usb);
  await expect(
    source.configure({center: 100e6, gain: null, ppm: 0})
  ).rejects.toThrow(/gain/);
  await expect(
    source.configure({center: 100e6, gain: 24, ppm: 1})
  ).rejects.toThrow(/PPM/);
  device.controlTransferIn.mockResolvedValueOnce({
    status: "ok",
    data: new DataView(new Uint8Array([0]).buffer)
  });
  await expect(
    source.configure({center: 100e6, gain: 24, ppm: 0})
  ).rejects.toThrow(/rejected/);
  device.transferIn.mockResolvedValueOnce({
    status: "ok",
    data: new DataView(new ArrayBuffer(2))
  });
  await expect(source.readSamples(128)).rejects.toThrow(/short block/);
  await source.close();
});

it("identifies HackRF Pro and programs a full 20 MSPS capture and matching wideband filter", async () => {
  const {device, commands, usb} = hackrf();
  device.controlTransferIn.mockImplementation(async (s) => {
    commands.push({direction: "in", ...s, bytes: new Uint8Array(0)});
    return {
      status: "ok",
      data: new DataView(new Uint8Array([s.request === 14 ? 5 : 1]).buffer)
    };
  });
  const source = await openHackrf(usb, 20000000);
  expect(source.info).toMatchObject({
    name: "HackRF Pro",
    minHz: 100000,
    sampleRate: 20000000,
    nativeRate: 20000000
  });
  await source.configure({
    center: 600e6,
    gain: 26,
    ppm: 0,
    sampleRate: 20000000
  });
  const rate = commands.find((c) => c.request === 6)!.bytes;
  expect(new DataView(rate.buffer).getUint32(0, true)).toBe(20000000);
  const filter = commands.find((c) => c.request === 7)!;
  expect(filter.value + filter.index * 65536).toBe(15000000);
  expect(commands.some((c) => c.request === 53 && c.value === 0)).toBe(true);
  await expect(
    source.configure({center: 600e6, gain: 26, ppm: 0, sampleRate: 8000000})
  ).rejects.toThrow(/Reconnect/);
  await source.close();
});

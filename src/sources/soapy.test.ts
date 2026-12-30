import {expect, it, vi} from "vitest";
import {BridgeConnection, openBridge} from "./soapy";
import {defaultSource, sourceDefaults} from "./model";
import {FakeSocket} from "./sources.fixture";

it("rejects bridge sequence gaps, ignores old retune generations and resolves pending reads on disconnect", async () => {
  vi.stubGlobal("WebSocket", FakeSocket);
  const connection = new BridgeConnection({...defaultSource, kind: "soapy"});
  await connection.configure({center: 100e6, gain: 20, ppm: 0});
  const first = connection.readSamples();
  FakeSocket.last.iq(99, 0); // Discard old-frequency data.
  FakeSocket.last.iq(0);
  expect([...new Uint8Array((await first).data)]).toEqual([1, 2, 3, 4]);
  const next = connection.readSamples();
  FakeSocket.last.iq(2);
  await expect(next).rejects.toThrow(/sequence gap/);
  await expect(connection.readSamples()).rejects.toThrow(/sequence gap/);
  expect(FakeSocket.last.close).toHaveBeenCalled();
});

it("stops a bounded bridge queue instead of silently dropping IQ", async () => {
  vi.stubGlobal("WebSocket", FakeSocket);
  const connection = new BridgeConnection({...defaultSource, kind: "soapy"});
  await connection.configure({center: 100e6, gain: 20, ppm: 0});
  for (let i = 0; i < 9; i++) {
    FakeSocket.last.iq(i);
  }
  await expect(connection.readSamples()).rejects.toThrow(/overflow/);
});

it("rejects an older bridge that silently returns CU8 for a requested higher-resolution stream", async () => {
  vi.stubGlobal("WebSocket", FakeSocket);
  await expect(
    openBridge({...defaultSource, kind: "soapy", iqFormat: "cf32"})
  ).rejects.toThrow(/requested IQ format/);
  expect(FakeSocket.last.close).toHaveBeenCalled();
});

it.each(["cs16", "cf32"] as const)(
  "passes %s bridge bytes unchanged and rejects format changes during reception",
  async (format) => {
    vi.stubGlobal("WebSocket", FakeSocket);
    FakeSocket.format = format;
    const connection = new BridgeConnection({
      ...defaultSource,
      kind: "soapy"
    });
    await connection.configure({center: 100e6, gain: 20, ppm: 0});
    const payload = new Uint8Array(
      format === "cs16"
        ? new Int16Array([-1, 2345, -32768, 32767]).buffer
        : new Float32Array([0.001, -0.0007, 0.5, -0.25]).buffer
    );
    const read = connection.readSamples();
    FakeSocket.last.iq(0, 1, payload);
    expect(new Uint8Array((await read).data)).toEqual(payload);
    const pending = connection.readSamples();
    FakeSocket.last.onmessage?.({
      data: JSON.stringify({
        type: "info",
        info: sourceDefaults("soapy", "cu8")
      })
    });
    await expect(pending).rejects.toThrow(/format changed/);
    expect(FakeSocket.last.close).toHaveBeenCalled();
  }
);

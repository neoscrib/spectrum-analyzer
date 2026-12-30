import {expect, it} from "vitest";
import {existsSync, readFileSync} from "node:fs";
import createMeteor from "../wasm-meteor/meteor";
import {defaults} from "../model";
import {meteorEngine} from "./engine";
import {wasmBinary, settings, fixture, hash, collector} from "./engine.fixture";

it.skipIf(!existsSync(fixture)).each([65536, 7291])(
  "matches reference frames and exact real-image pixels across %i-sample buffers",
  async (chunk) => {
    const wav = readFileSync(fixture);
    expect(hash(wav)).toBe(
      "c8be339e69db2b192f852c8ab5d2cb7c7b547552bab41fadd584e0296df0cdf8"
    );
    let at = 12;
    while (wav.toString("ascii", at, at + 4) !== "data") {
      at += 8 + wav.readUInt32LE(at + 4);
    }
    const raw = wav.subarray(at + 8);
    const native = await createMeteor({wasmBinary});
    const plugin = meteorEngine(
      {
        ...settings,
        meteor: {...defaults.meteor, mode: "qpsk", nrzm: false}
      },
      native,
      {
        sampleRate: 187500,
        format: "cs16",
        replay: {
          startSeconds: 0,
          durationSeconds: null,
          frequencyOffsetHz: 0
        }
      }
    );
    const c = collector();
    for (let at = 0; at < raw.length; at += chunk * 4) {
      c.take(plugin.process(raw.subarray(at, at + chunk * 4), at / 4));
    }
    c.take(plugin.process(new Uint8Array(), raw.length / 4));
    expect(c.status()).toMatchObject({
      frames: 903,
      badFrames: 17,
      packets: 3519,
      strips: 3437,
      jpegErrors: 0
    });
    const images = c.images.images();
    expect(
      images.map((i) => [i.apid, i.width, i.height, hash(i.pixels)])
    ).toEqual([
      [
        64,
        1568,
        656,
        "261a1e920279c9990a1473cf52fae0f70545cdec3d186967333515b5fcddca57"
      ],
      [
        65,
        1568,
        664,
        "852ac3c0184098790814df882b746707cc81a0deb0289801081001561fe8f881"
      ],
      [
        68,
        1568,
        656,
        "348a42a18e009d0a3564decfd5dc1d1fd8d9fa389b27afad5faeea811949532c"
      ]
    ]);
    plugin.dispose();
    expect(() => plugin.process(new Uint8Array(), 0)).toThrow(/disposed/);
  },
  20000
);

it("does not invent packets or images from noise, and releases/recreates native state", async () => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const native = await createMeteor({wasmBinary});
    const plugin = meteorEngine(
      {...settings, meteor: {...defaults.meteor, reacquireSeconds: 0.1}},
      native
    );
    let seed = 1234;
    const noise = Uint8Array.from({length: 131072}, () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return 128 + ((seed >>> 0) % 7) - 3;
    });
    const c = collector();
    for (let n = 0; n < 30; n++) {
      c.take(plugin.process(noise, n * 65536));
    }
    c.take(plugin.process(new Uint8Array(), 30 * 65536));
    expect(c.status()).toMatchObject({frames: 0, packets: 0, strips: 0});
    expect(c.status()!.reacquisitions).toBeGreaterThan(3);
    expect(c.images.images()).toEqual([]);
    expect(() => plugin.process(new Uint8Array(1), 0)).toThrow(/pair/);
    plugin.dispose();
  }
});

it("switches from a one-shot to continuous estimation, then stops all measurement when automatic is disabled", async () => {
  const native = await createMeteor({wasmBinary});
  const plugin = meteorEngine(
    {
      ...settings,
      meteor: {
        ...settings.meteor,
        tle: "METEOR-M2 4\n1 59051U 24039A   26323.63845458  .00000023  00000+0  30271-4 0  9998\n2 59051  98.7252 281.1433 0008139  81.1004 279.1095 14.22443947141360"
      }
    },
    native,
    {
      sampleRate: 240000,
      format: "cu8",
      replay: {
        startSeconds: 0,
        durationSeconds: null,
        frequencyOffsetHz: -2607,
        autoBias: false,
        historicalDoppler: true,
        recordingStartUtc: "2026-11-25T15:38:28.255Z",
        estimateBias: true
      }
    }
  );
  const c = collector();
  const readStatus = () => {
    c.take(plugin.process(new Uint8Array(), 0));
    return c.status()!.bias!;
  };
  try {
    expect(readStatus()).toMatchObject({enabled: true, automatic: false});
    expect(native._browser_bias_iq()).toBeGreaterThan(0);
    plugin.setMeteorBias!({action: "auto", enabled: true});
    expect(readStatus()).toMatchObject({enabled: true, automatic: true});
    plugin.setMeteorBias!({action: "auto", enabled: false});
    expect(readStatus()).toMatchObject({
      enabled: false,
      automatic: false,
      appliedHz: -2607,
      configuredHz: -2607
    });
    expect(native._browser_bias_iq()).toBe(0);
  } finally {
    plugin.dispose();
  }
});

it.skipIf(!existsSync(fixture))(
  "hands a small correction to the carrier loop and keeps image/counter state through hot controls",
  async () => {
    const wav = readFileSync(fixture);
    let start = 12;
    while (wav.toString("ascii", start, start + 4) !== "data") {
      start += 8 + wav.readUInt32LE(start + 4);
    }
    const raw = wav.subarray(start + 8);
    const native = await createMeteor({wasmBinary});
    const plugin = meteorEngine(
      {
        ...settings,
        meteor: {...defaults.meteor, mode: "qpsk", nrzm: false}
      },
      native,
      {sampleRate: 187500, format: "cs16"}
    );
    for (let at = 0; at < 187500 * 5 * 4; at += 65536 * 4) {
      plugin.process(raw.subarray(at, at + 65536 * 4), at / 4);
    }
    const frames = native._browser_stat(0);
    const height = native._browser_height(0);
    const carrier = native._browser_carrier();
    expect(frames).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
    plugin.setMeteorBias!({action: "apply", biasHz: 50});
    expect(native._browser_carrier()).toBeCloseTo(carrier - 50, 2);
    expect(native._browser_stat(0)).toBe(frames);
    expect(native._browser_height(0)).toBe(height);
    plugin.setMeteorBias!({action: "estimate", enabled: true});
    expect(native._browser_bias_iq()).toBeGreaterThan(0);
    plugin.setMeteorBias!({action: "estimate", enabled: false});
    expect(native._browser_bias_iq()).toBe(0);
    plugin.setMeteorBias!({action: "apply", biasHz: 1000});
    expect(native._browser_stat(0)).toBe(frames);
    expect(native._browser_height(0)).toBe(height);
    plugin.setMeteorBias!({action: "auto", enabled: true});
    expect(native._browser_bias_iq()).toBe(0);
    expect(() => plugin.setMeteorBias!({action: "apply", biasHz: NaN})).toThrow(
      /bandwidth/
    );
    plugin.dispose();
  }
);

it.each([0, 1])(
  "keeps frequency handoff in physical hertz for QPSK/OQPSK mode %i",
  async (oqpsk) => {
    const native = await createMeteor({wasmBinary});
    native._browser_init(240000, 72000, oqpsk, oqpsk, 0);
    native._browser_tune(0);
    native._browser_bias_tune(100, 1);
    expect(native._browser_carrier()).toBeCloseTo(-100, 2);
    native._browser_bias_tune(40, 1);
    expect(native._browser_carrier()).toBeCloseTo(-40, 2);
    expect(native._browser_stat(10)).toBe(0);
    native._browser_close();
  }
);

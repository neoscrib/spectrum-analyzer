import {expect, it} from "vitest";
import {moveCenter, validateSettings} from "../model";
import {inspectIqReplay} from "../recording/replay";
import {GOES_HZ} from "./model";
import {settings} from "./goes.fixture";

it("validates fixed channel and SigMF bandwidth, rates and sample formats", async () => {
  expect(() =>
    validateSettings(moveCenter(settings, GOES_HZ + 700000))
  ).toThrow(/inside/);
  expect(() => validateSettings({...settings, channel: GOES_HZ - 1})).toThrow(
    /1694/
  );
  const file = new File([new Uint8Array(4096)], "goes.sigmf-data");
  const meta = (rate: number) =>
    new File(
      [
        JSON.stringify({
          global: {"core:sample_rate": rate, "core:datatype": "ci16_le"},
          captures: [{"core:frequency": GOES_HZ}]
        })
      ],
      "goes.sigmf-meta"
    );
  const request = await inspectIqReplay(file, meta(5000000), settings);
  expect(request.source.format).toBe("cs16");
  expect(request.settings.center).toBe(GOES_HZ);
  expect(request.settings.channel).toBe(GOES_HZ);
  await expect(inspectIqReplay(file, meta(1000000), settings)).rejects.toThrow(
    /sample rate/
  );
});

it("uses the stereo WAV data chunk and recorded sample rate with the chosen RF center", async () => {
  // A padded, odd-length JUNK record precedes the two-channel PCM16 data.
  const wav = Buffer.alloc(54 + 4096);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(5000000, 24);
  wav.writeUInt32LE(20000000, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("JUNK", 36);
  wav.writeUInt32LE(1, 40);
  wav.write("data", 46);
  wav.writeUInt32LE(4096, 50);
  const request = () =>
    inspectIqReplay(new File([wav], "input.wav"), undefined, settings);
  expect((await request()).source).toMatchObject({
    center: settings.center,
    offset: 54,
    length: 4096,
    format: "cs16",
    sampleRate: 5000000
  });
  wav.writeUInt16LE(1, 22);
  await expect(request()).rejects.toThrow(/two channels/);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(4098, 50);
  await expect(request()).rejects.toThrow(/Truncated/);
});

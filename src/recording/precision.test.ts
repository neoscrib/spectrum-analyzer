import { expect, it } from "vitest";
import { defaults } from "../model";
import { sourceDefaults, validateSourceDecoder } from "../sources/model";
import { CaptureRecorder } from "./recorder";
import { captureName, metadataName } from "./model";
import { downloadSink } from "./storage";

it.each(["cs16", "cf32"] as const)(
  "records original %s bytes with correct sample counts, duration and file metadata",
  async (format) => {
    const receiver = sourceDefaults("soapy", format);
    const stride = format === "cs16" ? 4 : 8;
    const filename = captureName(
      defaults,
      "live",
      new Date("2026-12-10T00:00:00Z"),
      format,
    );
    expect(filename.endsWith(`.${format}`)).toBe(true);
    expect(metadataName(filename)).not.toContain(`.${format}`);
    const data = Uint8Array.from(
      { length: stride * 32 },
      (_, index) => (index * 17) & 255,
    );
    const recorder = new CaptureRecorder(
      downloadSink(filename),
      {
        filename,
        receiver,
        source: "live",
        settings: defaults,
        startedAt: "2026-12-10T00:00:00Z",
      },
      0.00001,
      () => {},
    ); // exactly 24 complex samples at 2.4 MSPS
    recorder.push(data.buffer);
    await recorder.finish("done");
    expect(recorder.state.written).toBe(24 * stride);
    expect(new Uint8Array(await recorder.state.blob!.arrayBuffer())).toEqual(
      data.slice(0, 24 * stride),
    );
    const meta = JSON.parse(recorder.state.metadata!);
    expect(meta.global["core:datatype"]).toBe(
      format === "cs16" ? "ci16_le" : "cf32_le",
    );
    expect(meta.annotations[0]["core:sample_count"]).toBe(24);
    expect(meta.global["core:description"]).toContain("0.000010 seconds");
    expect(meta.global["core:description"]).not.toContain("8-bit quantization");
    expect(() =>
      validateSourceDecoder({ ...defaults, decoder: "none" }, receiver),
    ).not.toThrow();
    expect(() =>
      validateSourceDecoder({ ...defaults, decoder: "wfm" }, receiver),
    ).toThrow(/CU8/);
  },
);
it("keeps high-resolution memory limits aligned to complete complex samples", async () => {
  const recorder = new CaptureRecorder(
    downloadSink("small.cf32"),
    {
      filename: "small.cf32",
      source: "live",
      settings: defaults,
      receiver: sourceDefaults("soapy", "cf32"),
      startedAt: "2026-12-10T00:00:00Z",
    },
    0,
    () => {},
    { memory: 15, queue: 16 },
  );
  recorder.push(new ArrayBuffer(16));
  await recorder.finish("done");
  expect(recorder.state.written).toBe(8);
  expect(
    JSON.parse(recorder.state.metadata!).annotations[0]["core:sample_count"],
  ).toBe(1);
});

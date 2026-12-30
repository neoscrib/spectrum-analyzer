import {expect, it, vi} from "vitest";
import {opusAvailable} from "./opus";

it("probes support for the exact Opus format and handles browser rejection", async () => {
  const probe = vi
    .fn<(config: AudioEncoderConfig) => Promise<{supported: boolean}>>()
    .mockResolvedValueOnce({supported: true})
    .mockRejectedValueOnce(Error("unsupported"));
  vi.stubGlobal("AudioEncoder", {isConfigSupported: probe});
  try {
    expect(await opusAvailable()).toBe(true);
    expect(probe).toHaveBeenCalledWith(
      expect.objectContaining({
        codec: "opus",
        sampleRate: 48000,
        numberOfChannels: 2
      })
    );
    expect(await opusAvailable()).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

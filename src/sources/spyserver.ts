import type {RadioSource, SourceOptions} from "./model";
import {openBridge} from "./soapy";

export const spyServerAddress = (value: string): string => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error("Enter an sdr://hostname:port SpyServer address.");
  }
  if (
    url.protocol !== "sdr:" ||
    !url.hostname ||
    url.username ||
    url.password ||
    (url.pathname && url.pathname !== "/") ||
    url.search ||
    url.hash ||
    value.length > 512
  ) {
    throw Error(
      "Enter an sdr://hostname:port address without credentials, a path or query."
    );
  }
  const port = url.port || "5555";
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw Error("Invalid SpyServer port.");
  }
  return `sdr://${url.hostname}:${Number(port)}`;
};
export const openSpyServer = (
  options: SourceOptions,
  sampleRate = 2400000,
  requirements?: {bandwidthHz: number; minSampleRate: number}
): Promise<RadioSource> => {
  const target = spyServerAddress(options.url);
  const relay = new URL("/api/spyserver", location.href);
  relay.protocol = relay.protocol === "https:" ? "wss:" : "ws:";
  return openBridge(
    {...options, url: relay.href, args: target, token: undefined},
    sampleRate,
    {
      bandwidth: options.spyBandwidth || requirements?.bandwidthHz || 0,
      minSampleRate: options.spyBandwidth
        ? 0
        : (requirements?.minSampleRate ?? 0)
    }
  ).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    throw Error(
      message.startsWith("Cannot reach the SDR bridge")
        ? "Cannot reach the SpyServer relay. Use Spectrum with its Go server online."
        : message.replaceAll("SDR bridge", "SpyServer relay")
    );
  });
};

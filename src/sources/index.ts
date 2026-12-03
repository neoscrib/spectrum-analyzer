import { openRtl } from "./rtl";
import { openHackrf } from "./hackrf";
import { openBridge } from "./soapy";
import { openSpyServer } from "./spyserver";
import { defaultSource, type SourceOptions, type RadioSource } from "./model";
/** No await before the USB chooser: retain the original user gesture. */
export function openSource(
  options: SourceOptions = defaultSource,
  sampleRate = 2400000,
  requirements?: { bandwidthHz: number; minSampleRate: number },
): Promise<RadioSource> {
  switch (options.kind) {
    case "rtl":
      return openRtl();
    case "hackrf":
      return openHackrf(navigator.usb, sampleRate);
    case "soapy":
      return openBridge(options, sampleRate);
    case "spyserver":
      return openSpyServer(options, sampleRate, requirements);
  }
}

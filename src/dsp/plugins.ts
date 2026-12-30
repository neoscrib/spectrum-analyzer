import type {GpsProcessing} from "../gps/diagnostics";
import type {MultiplexOptions} from "../plot-settings";
import type {MeteorBiasCommand} from "../meteor/bias";
import type {DecoderInput} from "../meteor/model";
import type {Settings} from "../model";
import type {DecoderEvent} from "../types";
import type {P25Policy} from "../p25/model";
import type {NfmMonitorConfig} from "../presets/model";
import type {SameOptions} from "../same/model";

/** A worker-owned instance, recreated on configuration/revision changes.
 * CU8 inputs remain worker-owned. Output buffers transfer ownership to consumers.
 * Metadata never aliases WASM memory. dispose() releases all native state. */
export interface DecoderPlugin {
  setSpeechEnabled?(enabled: boolean): void;
  process(iq: Uint8Array, firstSample: number): DecoderEvent[];
  /** Worker-only asynchronous path, serialized against process and configuration. */
  processAsync?(iq: Uint8Array, firstSample: number): Promise<DecoderEvent[]>;
  gpsDiagnostics?(): GpsProcessing | undefined;
  dispose(): void;
  setMeteorBias?(command: MeteorBiasCommand): void;
  setPolicy?(policy: P25Policy): void;
  setHold?(id: string | null): void;
  recenter?(settings: Settings): void;
  setMultiplexEnabled?(enabled: boolean, options?: MultiplexOptions): void;
  setStereoEnabled?(enabled: boolean): void;
  setRdsEnabled?(enabled: boolean): void;
  setSameOptions?(options: SameOptions): Promise<void>;
  finish?(): DecoderEvent[];
}
/** These imports are intentionally dynamic: metadata/UI must never pull in a
 * native decoder, its glue, or its protocol dependencies. */
export const createDecoder = async (
  s: Settings,
  policy: P25Policy,
  monitor: NfmMonitorConfig | null,
  input?: DecoderInput
): Promise<DecoderPlugin | undefined> => {
  switch (s.decoder) {
    case "goes":
      return (await import("./goes-plugin")).goesPlugin(s, input);
    case "nxdn":
      return (await import("./nxdn-plugin")).nxdnPlugin(s, input);
    case "dmr":
      return (await import("./dmr-plugin")).dmrPlugin(s, input);
    case "ais":
      return (await import("./ais-plugin")).aisPlugin(s, input);
    case "gps":
      return (await import("./gps-plugin")).gpsPlugin(s, input);
    case "adsb":
      return (await import("./adsb-plugin")).adsbPlugin(s, input);
    case "none":
      return undefined;
    case "wfm":
      return (await import("./wfm-plugin")).wfmPlugin(s);
    case "am":
      return (await import("./am-plugin")).amPlugin(s);
    case "wwv":
      return (await import("./wwv-plugin")).wwvPlugin(s);
    case "nfm":
      return (await import("./nfm-plugin")).nfmPlugin(s, monitor);
    case "ook":
      return (await import("./ook-plugin")).ookPlugin(s);
    case "p25":
      return (await import("./p25-plugin")).p25Plugin(s, policy);
    case "meteor":
      return (await import("./meteor-plugin")).meteorPlugin(s, input);
    case "rtl433":
      return (await import("./rtl433-plugin")).rtl433Plugin(s);
  }
};

import type {Settings} from "../model";

export interface TestSource {
  dispose?(): void;
  process(center: number, count?: number): Uint8Array;
}

/** Fixtures are optional dependencies of the selected decoder worker. */
export const createTestSource = async (
  kind: Settings["decoder"],
  ran?: number | null
): Promise<TestSource> => {
  switch (kind) {
    case "goes":
      return new (await import("../goes/fixtures")).GoesSignal();
    case "nxdn": {
      const native = await import("../wasm/nxdn");
      await native.default();
      const generator = new native.NxdnTestSource(ran ?? 12);
      return {
        dispose: () => generator.free(),
        process: (center, count = 65536) => generator.process(center, count)
      };
    }
    case "dmr":
      return new (await import("../dmr/fixtures")).DmrSignal();
    case "ais":
      return new (await import("../ais/fixtures")).AisTestSignal();
    case "gps": {
      const {module: native} = await (await import("./gps-wasm")).loadGpsWasm();
      const source = new native.GpsTestSource();
      return {
        process: (center, count = 65536) => source.process(center, count)
      };
    }
    case "adsb":
      return new (await import("../adsb/fixtures")).AdsbTestSignal();
    case "meteor": {
      let seed = 123456789;
      return {
        process: (_center, count = 65536) => {
          return Uint8Array.from({length: count * 2}, () => {
            seed ^= seed << 13;
            seed ^= seed >>> 17;
            seed ^= seed << 5;
            return 128 + ((seed >>> 0) % 7) - 3;
          });
        }
      };
    }
    case "p25": {
      const native = await import("../wasm/p25");
      await native.default();
      const source = new native.P25TestSource();
      return {
        process: (center, count = 65536) => source.process(center, count)
      };
    }
    case "am":
      return new (await import("./am-synthetic")).AmTestSignal();
    case "wwv":
      return new (await import("./wwv-synthetic")).WwvTestSignal();
    case "nfm":
      return new (await import("./nfm-synthetic")).NfmTestSignal();
    case "ook":
      return new (await import("./ook-synthetic")).OokTestSignal();
    case "rtl433":
      return new (await import("./rtl433-synthetic")).Rtl433TestSignal();
    default:
      return new (await import("./synthetic")).TestSignal();
  }
};

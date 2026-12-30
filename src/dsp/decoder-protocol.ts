import type {Decision} from "../gpu/runtime";
import type {GpsProcessing} from "../gps/diagnostics";
import type {MeteorBiasCommand} from "../meteor/bias";
import type {DecoderInput} from "../meteor/model";
import type {Settings} from "../model";
import type {P25Policy} from "../p25/model";
import type {NfmMonitorConfig} from "../presets/model";
import type {DecoderEvent} from "../types";
import type {SameOptions} from "../same/model";
import type {MultiplexOptions} from "../plot-settings";

export type DecoderRequest =
  | {type: "speech-options"; enabled: boolean}
  | {type: "same-options"; options: SameOptions}
  | {type: "meteor-bias"; command: MeteorBiasCommand}
  | {
      type: "configure";
      settings: Settings;
      policy: P25Policy;
      monitor: NfmMonitorConfig | null;
      multiplex: boolean;
      multiplexOptions?: MultiplexOptions | undefined;
      speech?: boolean;
      input?: DecoderInput | undefined;
    }
  | {type: "process"; data: ArrayBuffer; firstSample: number}
  | {type: "test"; firstSample: number}
  | {type: "recenter"; settings: Settings}
  | {type: "wfm-multiplex"; enabled: boolean; options: MultiplexOptions}
  | {type: "wfm-stereo"; enabled: boolean}
  | {type: "wfm-rds"; enabled: boolean}
  | {type: "p25-policy"; policy: P25Policy}
  | {type: "nfm-hold"; holdId: string | null};
export type DecodedBlock = {
  acceleration?: Decision[] | undefined;
  data: ArrayBuffer;
  events: DecoderEvent[];
  gps?: GpsProcessing | undefined;
};
export type DecoderReply = {id: number} & (
  {type: "done"; block?: DecodedBlock} | {type: "error"; message: string}
);

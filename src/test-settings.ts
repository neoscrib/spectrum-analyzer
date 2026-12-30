import {AIS_CENTER, AIS_CHANNELS} from "./ais/model";
import {GOES_HZ} from "./goes/model";
import {gpsFrequency} from "./gps/model";
import {decoders, defaults, SAMPLE_RATE, type Settings} from "./model";
import {required} from "./required";

type Tuning = Pick<Settings, "center" | "channel" | "span">;

const tuning = (
  center: number,
  channel = center,
  span = SAMPLE_RATE
): Tuning => ({center, channel, span});

// Synthetic transmitters use fixed RF offsets. Keep all other decoder
// preferences and preserve the current zoom for the default FM example.
const testTuning = (s: Settings): Tuning => {
  switch (s.decoder) {
    case "nxdn":
    case "dmr":
      return tuning(438400000, 438500000);
    case "ais":
      return tuning(
        AIS_CENTER,
        s.ais.channels === "both" ? AIS_CENTER : AIS_CHANNELS[s.ais.channels]
      );
    case "gps":
      return tuning(gpsFrequency(s.gps));
    case "adsb":
      return tuning(1090000000);
    case "meteor":
      return tuning(137750000, 137900000, 600000);
    case "rtl433":
    case "ook":
      return tuning(433750000, 433920000, 600000);
    case "nfm":
      return tuning(462400000, 462562500, 600000);
    case "p25":
      return tuning(852400000, 853075000);
    case "wwv":
      return tuning(25050000, 25000000, 150000);
    case "goes":
      return tuning(GOES_HZ);
    case "am":
      return tuning(120000000, 120100000, 300000);
    case "none":
    case "wfm":
      return tuning(defaults.center, defaults.channel, s.span);
  }
};

export const testSettings = (current: Settings): Settings => {
  const decoder = current.decoder === "none" ? "wfm" : current.decoder;
  const manifest = required(
    decoders.find((d) => d.id === decoder),
    "decoder"
  );
  const bandwidth = manifest.bandwidths.includes(current.bandwidth)
    ? current.bandwidth
    : manifest.requirements.bandwidthHz;
  return {...current, ...testTuning(current), decoder, bandwidth};
};

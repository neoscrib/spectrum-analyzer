import type {GpsPeak, GpsBatch, GpsFix} from "./model";

export const peak: GpsPeak = {
  sample: 1200000,
  prn: 12,
  dopplerHz: 250,
  codeDelayChips: 511.5,
  metric: 13,
  secondaryRatio: 3,
  threshold: 10,
  accepted: true,
  correlation: [1, 2, 13, 1]
};
export const fix: GpsFix = {
  sample: 2400000,
  gpsWeek: 2000,
  weekEraResolved: true,
  gpsTow: 3600,
  latitude: 45.125,
  longitude: -93.25,
  altitudeM: 320.15,
  ecef: [0, 0, 0],
  clockBiasS: 0.00001,
  clockReferenceTow: 3600,
  gdop: 2.7,
  pdop: 2.1,
  hdop: 1.7,
  residualRmsM: 5.5,
  horizontalSigmaM: 4.25,
  satellites: [
    {
      prn: 7,
      pseudorangeM: 21000000,
      transmitTow: 3599.93,
      satelliteClockS: 0,
      azimuthDeg: 90,
      elevationDeg: 45,
      residualM: 1,
      sigmaM: 2
    }
  ],
  ionosphereCorrected: false,
  troposphereCorrected: true,
  utcUnixSeconds: null
};
export const batch: GpsBatch = {
  source: "test",
  sample: 2400000,
  sampleRate: 2400000,
  gaps: 0,
  losses: 0,
  processingMs: 6,
  acquisitionMs: 1,
  acquisition: {
    cycle: 1,
    prn: 13,
    bin: 1,
    bins: 40,
    searched: 1,
    threshold: 10,
    results: [peak],
    verifying: false,
    capacityReached: false
  },
  channels: [],
  subframes: [],
  ephemerides: [],
  ionoUtc: null,
  fix,
  reason: "",
  clockEpoch: null
};

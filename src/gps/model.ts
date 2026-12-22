export const GPS_L1 = 1_575_420_000;
export const GPS_BANDWIDTH = 2_046_000;
export interface GpsOptions {
  prns: number[];
  dopplerMaxHz: number;
  dopplerStepHz: number;
  frequencyBiasHz: number;
  coherentMs: number;
  noncoherent: number;
  maxChannels: number;
  workBudget: number;
  pfa: number;
}
export const gpsDefaults: GpsOptions = {
  prns: Array.from({ length: 32 }, (_, i) => i + 1),
  dopplerMaxHz: 10000,
  dopplerStepHz: 500,
  frequencyBiasHz: 0,
  coherentMs: 1,
  noncoherent: 16,
  maxChannels: 8,
  workBudget: 4,
  pfa: 0.001,
};
export function validateGps(o: GpsOptions) {
  if (
    !o ||
    !Array.isArray(o.prns) ||
    !o.prns.length ||
    o.prns.length > 32 ||
    new Set(o.prns).size !== o.prns.length ||
    o.prns.some((p) => !Number.isInteger(p) || p < 1 || p > 32)
  )
    throw Error("Choose distinct GPS PRNs from 1 to 32.");
  if (
    !Number.isFinite(o.dopplerMaxHz) ||
    o.dopplerMaxHz < 500 ||
    o.dopplerMaxHz > 100000 ||
    ![125, 250, 500, 1000].includes(o.dopplerStepHz) ||
    o.dopplerStepHz > 500 / o.coherentMs ||
    !Number.isFinite(o.frequencyBiasHz) ||
    Math.abs(o.frequencyBiasHz) > 200000 ||
    ![1, 2].includes(o.coherentMs) ||
    ![4, 8, 16, 32, 64].includes(o.noncoherent) ||
    !Number.isInteger(o.maxChannels) ||
    o.maxChannels < 4 ||
    o.maxChannels > 16 ||
    !Number.isInteger(o.workBudget) ||
    o.workBudget < 1 ||
    o.workBudget > 16 ||
    !Number.isFinite(o.pfa) ||
    o.pfa < 1e-6 ||
    o.pfa > 0.01
  )
    throw Error(
      "Choose valid GPS acquisition bounds, integrations and processing budget.",
    );
}
export interface GpsPeak {
  sample: number;
  prn: number;
  dopplerHz: number;
  codeDelayChips: number;
  metric: number;
  secondaryRatio: number;
  threshold: number;
  accepted: boolean;
  correlation: number[];
}
export interface GpsChannel {
  sample: number;
  codeEpoch: number;
  prn: number;
  state: "pull-in" | "tracking";
  cn0: number | null;
  dopplerHz: number;
  codePhaseChips: number;
  codeErrorChips: number;
  codeRateHz: number;
  carrierLock: number;
  lockSeconds: number;
  bitSync: boolean;
  bitEdgeConfidence: number;
  validSubframes: number;
  rejectedCandidates: number;
  tow: number | null;
  gpsWeek: number | null;
  weekEraResolved: boolean;
  ephemeris: boolean;
  health: number | null;
  early: number;
  prompt: number;
  late: number;
  rawBits: string;
}
export interface GpsSubframe {
  prn: number;
  id: number;
  tow: number;
  startSample: number;
  startEpoch: number;
  polarity: number;
  words: number[];
  data: number[];
  bits: string;
  parityValid: boolean;
  alert: boolean;
}
export interface GpsEphemeris {
  cached: boolean;
  sf1Tow: number;
  prn: number;
  week: number;
  weekEraResolved: boolean;
  health: number;
  ura: number;
  iode: number;
  iodc: number;
  toe: number;
  toc: number;
  sqrtA: number;
  e: number;
  m0: number;
  deltaN: number;
  omega0: number;
  inclination: number;
  argument: number;
  omegaDot: number;
  inclinationDot: number;
  cuc: number;
  cus: number;
  cic: number;
  cis: number;
  crc: number;
  crs: number;
  af0: number;
  af1: number;
  af2: number;
  tgd: number;
}
export interface GpsFix {
  sample: number;
  gpsWeek: number;
  weekEraResolved: boolean;
  gpsTow: number;
  latitude: number;
  longitude: number;
  altitudeM: number;
  ecef: number[];
  clockBiasS: number;
  clockReferenceTow: number;
  gdop: number;
  pdop: number;
  hdop: number;
  residualRmsM: number;
  horizontalSigmaM: number;
  satellites: {
    prn: number;
    pseudorangeM: number;
    transmitTow: number;
    satelliteClockS: number;
    azimuthDeg: number;
    elevationDeg: number;
    residualM: number;
    sigmaM: number;
  }[];
  ionosphereCorrected: boolean;
  troposphereCorrected: boolean;
  utcUnixSeconds: number | null;
}
export interface GpsBatch {
  cacheUpdates?: Record<string, [string, string, string] | null>;
  runtime?: {
    engine: "simd" | "scalar";
    restoredEphemerides?: number;
    acquisitionMode?: "worker" | "fallback" | "replay";
    acquisitionError?: string;
    acquisitionLimited: boolean;
    acquisitionCells: number;
    acquisitionBudgetMs: number;
  };
  input?: Record<string, unknown>;
  source: "live" | "replay" | "test";
  referenceTime?: string;
  sample: number;
  sampleRate: number;
  gaps: number;
  losses: number;
  processingMs: number;
  acquisitionMs: number;
  acquisition: {
    cycle: number;
    prn: number | null;
    bin: number;
    bins: number;
    searched: number;
    threshold: number;
    results: GpsPeak[];
    verifying: boolean;
    capacityReached: boolean;
  };
  channels: GpsChannel[];
  subframes: GpsSubframe[];
  ephemerides: GpsEphemeris[];
  ionoUtc: unknown | null;
  fix: GpsFix | null;
  reason: string;
  clockEpoch: [number, number] | null;
}

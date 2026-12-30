import type {NxdnBatch} from "../nxdn/model";
import {type Metrics, emptyMetrics} from "./metrics";
import type {AdsbBatch} from "../adsb/model";
import type {GpsBatch} from "../gps/model";
import type {DmrBatch} from "../dmr/model";
import type {AisBatch} from "../ais/model";
import type {Archive} from "../goes/archive";
import {MeteorImageStore} from "../meteor/image-store";
import type {MeteorStatus, ChannelImage} from "../meteor/model";
import type {SameBatch} from "../same/model";
import {useRef, useState} from "react";
import type {RdsStatus} from "../rds/model";
import type {
  Rtl433Message,
  Rtl433Status,
  Rtl433Protocol
} from "../rtl433/model";
import type {OokCapture, OokStatus} from "../ook/model";
import type {
  NfmFeed,
  NfmTelemetry,
  NfmActivity,
  NfmMonitorConfig
} from "../presets/model";
import type {WwvStatus} from "../types";

export interface DecoderState {
  gps: GpsBatch | null;
  setGps: React.Dispatch<React.SetStateAction<GpsBatch | null>>;
  goes: Archive | null;
  setGoes: React.Dispatch<React.SetStateAction<Archive | null>>;
  nxdn: NxdnBatch | null;
  setNxdn: React.Dispatch<React.SetStateAction<NxdnBatch | null>>;
  dmr: DmrBatch | null;
  setDmr: React.Dispatch<React.SetStateAction<DmrBatch | null>>;
  ais: AisBatch | null;
  setAis: React.Dispatch<React.SetStateAction<AisBatch | null>>;
  adsbQueue: React.RefObject<AdsbBatch[]>;
  meteorStatus: MeteorStatus | null;
  setMeteorStatus: React.Dispatch<React.SetStateAction<MeteorStatus | null>>;
  meteorImages: ChannelImage[];
  setMeteorImages: React.Dispatch<React.SetStateAction<ChannelImage[]>>;
  meteorConstellation: Float32Array<ArrayBufferLike> | null;
  setMeteorConstellation: React.Dispatch<
    React.SetStateAction<Float32Array<ArrayBufferLike> | null>
  >;
  meteorStore: React.RefObject<MeteorImageStore>;
  meteorCapture: string | undefined;
  setMeteorCapture: React.Dispatch<React.SetStateAction<string | undefined>>;
  resetMeteor: () => void;
  rtlStatus: Rtl433Status | null;
  setRtlStatus: React.Dispatch<React.SetStateAction<Rtl433Status | null>>;
  rtlProtocols: Rtl433Protocol[];
  setRtlProtocols: React.Dispatch<React.SetStateAction<Rtl433Protocol[]>>;
  rtlMessages: Rtl433Message[];
  setRtlMessages: React.Dispatch<React.SetStateAction<Rtl433Message[]>>;
  rtlLatest: React.RefObject<Rtl433Status | null>;
  rtlPending: React.RefObject<Rtl433Message[]>;
  rtlId: React.RefObject<number>;
  rtlTest: boolean;
  setRtlTest: React.Dispatch<React.SetStateAction<boolean>>;
  flushRtl: () => void;
  ookStatus: OokStatus | null;
  setOokStatus: React.Dispatch<React.SetStateAction<OokStatus | null>>;
  ookCaptures: OokCapture[];
  setOokCaptures: React.Dispatch<React.SetStateAction<OokCapture[]>>;
  ookLatest: React.RefObject<OokStatus | null>;
  ookPending: React.RefObject<OokCapture[]>;
  ookId: React.RefObject<number>;
  ookTest: boolean;
  setOokTest: React.Dispatch<React.SetStateAction<boolean>>;
  nfmFeed: NfmFeed;
  setNfmFeed: React.Dispatch<React.SetStateAction<NfmFeed>>;
  nfmStatus: React.RefObject<NfmTelemetry | null>;
  nfmPending: React.RefObject<NfmActivity[]>;
  appliedMonitor: NfmMonitorConfig | null;
  setAppliedMonitor: React.Dispatch<
    React.SetStateAction<NfmMonitorConfig | null>
  >;
  nfmTest: boolean;
  setNfmTest: React.Dispatch<React.SetStateAction<boolean>>;
  rds: RdsStatus | null;
  setRds: React.Dispatch<React.SetStateAction<RdsStatus | null>>;
  sameQueue: React.RefObject<SameBatch[]>;
  sameSession: number;
  setSameSession: React.Dispatch<React.SetStateAction<number>>;
  pendingRds: React.RefObject<RdsStatus | null>;
  rdsTest: boolean;
  setRdsTest: React.Dispatch<React.SetStateAction<boolean>>;
  metrics: Metrics;
  setMetrics: React.Dispatch<React.SetStateAction<Metrics>>;
  wwv: WwvStatus | null;
  setWwv: React.Dispatch<React.SetStateAction<WwvStatus | null>>;
  wwvOrigin: "live" | "test" | null;
  setWwvOrigin: React.Dispatch<React.SetStateAction<"live" | "test" | null>>;
  lastWwv: React.RefObject<WwvStatus | null>;
}

export const useDecoderState = (): DecoderState => {
  const [gps, setGps] = useState<GpsBatch | null>(null);
  const [goes, setGoes] = useState<Archive | null>(null);
  const [nxdn, setNxdn] = useState<NxdnBatch | null>(null);
  const [dmr, setDmr] = useState<DmrBatch | null>(null);
  const [ais, setAis] = useState<AisBatch | null>(null);
  const adsbQueue = useRef<AdsbBatch[]>([]);
  const [meteorStatus, setMeteorStatus] = useState<MeteorStatus | null>(null);
  const [meteorImages, setMeteorImages] = useState<ChannelImage[]>([]);
  const [meteorConstellation, setMeteorConstellation] =
    useState<Float32Array | null>(null);
  const meteorStore = useRef(new MeteorImageStore());
  const [meteorCapture, setMeteorCapture] = useState<string>();
  const resetMeteor = () => {
    setMeteorCapture(undefined);
    meteorStore.current.clear();
    setMeteorStatus(null);
    setMeteorImages([]);
    setMeteorConstellation(null);
  };
  const [rtlStatus, setRtlStatus] = useState<Rtl433Status | null>(null);
  const [rtlProtocols, setRtlProtocols] = useState<Rtl433Protocol[]>([]);
  const [rtlMessages, setRtlMessages] = useState<Rtl433Message[]>([]);
  const rtlLatest = useRef<Rtl433Status | null>(null);
  const rtlPending = useRef<Rtl433Message[]>([]);
  const rtlId = useRef(0);
  const [rtlTest, setRtlTest] = useState(false);
  const flushRtl = () => {
    if (rtlLatest.current) {
      setRtlStatus(rtlLatest.current);
    }
    if (rtlPending.current.length) {
      const messages = rtlPending.current.splice(0);
      setRtlMessages((old) => [...old, ...messages].slice(-300));
    }
  };
  const [ookStatus, setOokStatus] = useState<OokStatus | null>(null);
  const [ookCaptures, setOokCaptures] = useState<OokCapture[]>([]);
  const ookLatest = useRef<OokStatus | null>(null);
  const ookPending = useRef<OokCapture[]>([]);
  const ookId = useRef(0);
  const [ookTest, setOokTest] = useState(false);
  const [nfmFeed, setNfmFeed] = useState<NfmFeed>({status: null, events: []});
  const nfmStatus = useRef<NfmTelemetry | null>(null);
  const nfmPending = useRef<NfmActivity[]>([]);
  const [appliedMonitor, setAppliedMonitor] = useState<NfmMonitorConfig | null>(
    null
  );
  const [nfmTest, setNfmTest] = useState(false);
  const [rds, setRds] = useState<RdsStatus | null>(null);
  const sameQueue = useRef<SameBatch[]>([]);
  const [sameSession, setSameSession] = useState(0);
  const pendingRds = useRef<RdsStatus | null>(null);
  const [rdsTest, setRdsTest] = useState(false);
  const [metrics, setMetrics] = useState(emptyMetrics);
  const [wwv, setWwv] = useState<WwvStatus | null>(null);
  const [wwvOrigin, setWwvOrigin] = useState<"live" | "test" | null>(null);
  const lastWwv = useRef<WwvStatus | null>(null);

  return {
    gps,
    setGps,
    goes,
    setGoes,
    dmr,
    nxdn,
    setNxdn,
    setDmr,
    ais,
    setAis,
    adsbQueue,
    meteorStatus,
    setMeteorStatus,
    meteorImages,
    setMeteorImages,
    meteorConstellation,
    setMeteorConstellation,
    meteorStore,
    meteorCapture,
    setMeteorCapture,
    resetMeteor,
    rtlStatus,
    setRtlStatus,
    rtlProtocols,
    setRtlProtocols,
    rtlMessages,
    setRtlMessages,
    rtlLatest,
    rtlPending,
    rtlId,
    rtlTest,
    setRtlTest,
    flushRtl,
    ookStatus,
    setOokStatus,
    ookCaptures,
    setOokCaptures,
    ookLatest,
    ookPending,
    ookId,
    ookTest,
    setOokTest,
    nfmFeed,
    setNfmFeed,
    nfmStatus,
    nfmPending,
    appliedMonitor,
    setAppliedMonitor,
    nfmTest,
    setNfmTest,
    rds,
    setRds,
    sameQueue,
    sameSession,
    setSameSession,
    pendingRds,
    rdsTest,
    setRdsTest,
    metrics,
    setMetrics,
    wwv,
    setWwv,
    wwvOrigin,
    setWwvOrigin,
    lastWwv
  };
};

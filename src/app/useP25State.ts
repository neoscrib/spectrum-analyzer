import {
  type P25Profiles,
  loadProfiles,
  newSite,
  saveSite,
  siteFor
} from "../p25/profiles";
import {type P25Mix, DEFAULT_P25_MIX} from "../p25/audio";
import {required} from "../required.ts";
import {useEffect, useMemo, useRef, useState, type SetStateAction} from "react";
import type {
  P25Config,
  P25AudioIssue,
  P25Feed,
  P25Event,
  P25Status
} from "../p25/model";

import {AutoCenterTiming} from "../p25/auto-center";
import {P25ControlSearch} from "../p25/control-search";

import type {ReceiverState} from "./useReceiverState";

export interface P25State {
  profiles: P25Profiles;
  setProfiles: React.Dispatch<SetStateAction<P25Profiles>>;
  profileSaveFailed: boolean;
  setProfileSaveFailed: React.Dispatch<SetStateAction<boolean>>;
  p25Config: P25Config;
  primary: number;
  setP25Config: (change: SetStateAction<P25Config>) => void;
  p25Feed: P25Feed;
  setP25Feed: React.Dispatch<SetStateAction<P25Feed>>;
  p25Generation: number;
  setP25Generation: React.Dispatch<SetStateAction<number>>;
  p25Test: boolean;
  setP25Test: React.Dispatch<SetStateAction<boolean>>;
  p25Pending: React.RefObject<P25Event[]>;
  p25Timing: React.RefObject<P25AudioIssue[]>;
  p25Status: React.RefObject<P25Status | null>;
  p25ReceivedAt: React.RefObject<number>;
  autoCenterTiming: React.RefObject<AutoCenterTiming>;
  controlSearch: React.RefObject<P25ControlSearch>;
  controlSearchMessage: string;
  setControlSearchMessage: React.Dispatch<SetStateAction<string>>;
  p25Mix: P25Mix;
  setP25Mix: React.Dispatch<SetStateAction<P25Mix>>;
}

export const useP25State = (hardware: ReceiverState): P25State => {
  const {settings} = hardware;
  const [profiles, setProfiles] = useState(() => loadProfiles(settings));
  const [profileSaveFailed, setProfileSaveFailed] = useState(false);
  const profileHz =
    settings.decoder === "p25"
      ? settings.channel
      : (profiles.lastControl ?? settings.channel);
  const p25Config = useMemo(
    () => siteFor(profiles.sites, profileHz) ?? newSite(profileHz),
    [profiles.sites, profileHz]
  );
  const primary = required(p25Config.controls[0], "P25 control channel");
  const setP25Config = (change: SetStateAction<P25Config>) => {
    setProfiles((previous) => {
      const current = siteFor(previous.sites, primary) ?? newSite(primary);
      const next = typeof change === "function" ? change(current) : change;
      return saveSite(previous, next);
    });
  };
  const [p25Feed, setP25Feed] = useState<P25Feed>({
    status: null,
    events: []
  });
  const [p25Generation, setP25Generation] = useState(0);
  const [p25Test, setP25Test] = useState(false);
  const p25Pending = useRef<P25Event[]>([]);
  const p25Timing = useRef<P25AudioIssue[]>([]);
  const p25Status = useRef<P25Status | null>(null);
  const p25ReceivedAt = useRef(0);
  const autoCenterTiming = useRef(new AutoCenterTiming());
  const controlSearch = useRef(new P25ControlSearch());
  const [controlSearchMessage, setControlSearchMessage] = useState("");
  const [p25Mix, setP25Mix] = useState(DEFAULT_P25_MIX);
  useEffect(() => setP25Mix(DEFAULT_P25_MIX), [primary]);

  return {
    profiles,
    setProfiles,
    profileSaveFailed,
    setProfileSaveFailed,
    p25Config,
    primary,
    setP25Config,
    p25Feed,
    setP25Feed,
    p25Generation,
    setP25Generation,
    p25Test,
    setP25Test,
    p25Pending,
    p25Timing,
    p25Status,
    p25ReceivedAt,
    autoCenterTiming,
    controlSearch,
    controlSearchMessage,
    setControlSearchMessage,
    p25Mix,
    setP25Mix
  };
};

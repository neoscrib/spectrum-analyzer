import {sourceDefaults} from "../sources/model";
import {type SiteSurvey, type Suggestion, proposals} from "./discovery";

import type {DmrEvent} from "./model";

export const radio = sourceDefaults("rtl");

export const rest = 461175000;

export const traffic = 461975000;

export const far = 468562500;

export const group = {LSN: 7, Group: true, Target: 42};

export const beacon = (at: number, active = true, LSN = 1): DmrEvent => {
  return {
    At: at,
    Slot: 1,
    Color: 3,
    Burst: "CSBK",
    State: "burst",
    Errors: 0,
    SyncDistance: 0,
    Control: {
      Kind: "Site status",
      Rest: LSN,
      Activity: active ? [group] : []
    }
  };
};

export const call = (at: number, id = 1): DmrEvent => {
  return {
    ...beacon(at),
    Burst: "Voice B",
    Control: {Kind: "Voice grant", Rest: 1},
    Voice: {
      ID: id,
      Source: 1001,
      Group: true,
      Target: 42,
      Lane: 1,
      Emergency: false,
      End: false
    }
  };
};

export const result = (rx: SiteSurvey): Suggestion[] => {
  return proposals(rx.snapshot());
};

export const suggestion: Suggestion = {
  hz: rest,
  number: 1,
  beacons: 3,
  corroborated: 1,
  matches: 2,
  color: 3,
  confidence: "High",
  lastGroup: 42,
  lastLSN: 1
};

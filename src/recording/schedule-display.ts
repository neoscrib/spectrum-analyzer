import {tuningText} from "../notes/tuning";
import type {Target} from "./schedules";

export const when = (ms: number): string =>
  new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short"
  });

export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export const tuning = (t: Target): string => {
  return [
    t.generated ? "Test" : "Live",
    tuningText(t.settings),
    "Center " + t.settings.center / 1e6 + " MHz",
    t.settings.sampleRate / 1e6 + " MSPS",
    t.monitor ? "Bank window" : ""
  ]
    .filter(Boolean)
    .join(" · ");
};

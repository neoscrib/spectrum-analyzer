/** Supported ISO 8601-2 repeating intervals. The duration is the recording
 * length; F is the independent start-to-start cadence. Store the wall clock,
 * not just an epoch, for local day/week schedules across DST. */
export type Unit = "S" | "H" | "D" | "W" | "M" | "Y";
export interface Interval {
  start: string;
  seconds: number;
  unit?: Unit | undefined;
  every: number;
  count?: number | undefined;
  days?: number[] | undefined;
}
export const localStamp = (date: Date): string =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19);
const zonePattern = /(Z|[+-]\d\d:\d\d)$/;
export const zoneOf = (start: string): string =>
  start.match(zonePattern)?.[0] ?? "";
const parts = (start: string) => {
  if (
    !/^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)?$/.test(start)
  ) {
    throw Error("Enter a start date and time.");
  }
  const zone = zoneOf(start);
  const wall = start.replace(zonePattern, "");
  const stamp = wall.length === 16 ? wall + ":00" : wall;
  const epoch = Date.parse(start);
  const d = new Date(epoch);
  const utc = new Date(stamp + "Z");
  if (
    !Number.isFinite(epoch) ||
    !Number.isFinite(utc.getTime()) ||
    utc.toISOString().slice(0, 19) !== stamp ||
    (!zone && localStamp(d) !== stamp)
  ) {
    throw Error("Invalid or nonexistent local date or time.");
  }
  return {epoch, utc, day: utc.getUTCDay() || 7, zone};
};
export const weekday = (start: string): number => parts(start).day;
const validate = (i: Interval) => {
  const {day} = parts(i.start);
  if (!Number.isSafeInteger(i.seconds) || i.seconds < 1 || i.seconds > 21600) {
    throw Error("Choose a duration from 1 second to 6 hours.");
  }
  if (!i.unit) {
    return i;
  }
  if (!Number.isSafeInteger(i.every) || i.every < 1 || i.every > 1e9) {
    throw Error("Enter a positive whole repeat interval.");
  }
  if (
    i.count !== undefined &&
    (!Number.isSafeInteger(i.count) || i.count < 1 || i.count > 1e9)
  ) {
    throw Error("Enter a positive occurrence count.");
  }
  if (
    i.days &&
    (i.unit !== "W" ||
      !i.days.includes(day) ||
      new Set(i.days).size !== i.days.length)
  ) {
    throw Error("Weekly days must include the start day without duplicates.");
  }
  let period;
  if (i.unit === "S") {
    period = i.every;
  } else if (i.unit === "H") {
    period = i.every * 3600;
  } else {
    period = Infinity;
  }
  if (period <= i.seconds && i.count !== 1) {
    throw Error(
      "Allow time between recordings. The repeat interval must exceed the duration."
    );
  }
  return i;
};
export const parseInterval = (text: string): Interval => {
  const parts = text.trim().split("/");
  const [head = "", second = "", third = "", fourth = ""] = parts;
  const repeated = parts.length === 4;
  const repeat = repeated ? /^R(\d*)$/.exec(head) : null;
  const cadence = repeated
    ? /^F(\d+)([SHDWMY])(?:|L\{([1-7](?:,[1-7])*)\}KN)$/.exec(fourth)
    : null;
  const duration = /^PT(?:(\d+)H|)(?:(\d+)M|)(?:(\d+)S|)$/.exec(
    repeated ? third : second
  );
  const start = repeated ? second : head;
  if (!start || !duration || (parts.length !== 2 && (!repeat || !cadence))) {
    throw Error(
      "Use start/PT15M once or R4/start/PT15M/F1W for weekly recordings."
    );
  }
  const count = repeat?.[1];
  const [, h, m, s] = duration;
  const [, every, unit, days] = cadence ?? [];
  return validate({
    start,
    seconds: Number(h || 0) * 3600 + Number(m || 0) * 60 + Number(s || 0),
    unit: unit as Unit | undefined,
    every: Number(every || 1),
    count: count ? Number(count) : undefined,
    days: days
      ?.split(",")
      .map(Number)
      .sort((a, b) => a - b)
  });
};
export const formatInterval = (i: Interval): string => {
  const h = Math.floor(i.seconds / 3600);
  const m = Math.floor(i.seconds / 60) % 60;
  const s = i.seconds % 60;
  const duration =
    "PT" + (h ? h + "H" : "") + (m ? m + "M" : "") + (s ? s + "S" : "");
  const base = i.start + "/" + duration;
  return i.unit
    ? "R" +
        (i.count ?? "") +
        "/" +
        base +
        "/F" +
        i.every +
        i.unit +
        (i.days?.length ? "L{" + i.days.join(",") + "}KN" : "")
    : base;
};
export const occurrence = (i: Interval, index: number): number => {
  if (index < 0 || index >= (i.unit ? (i.count ?? Infinity) : 1)) {
    return Infinity;
  }
  const {epoch, utc, day, zone} = parts(i.start);
  if (index === 0) {
    return epoch;
  }
  const steps = index * i.every;
  if (i.unit === "S" || i.unit === "H") {
    const time = epoch + steps * (i.unit === "H" ? 3600000 : 1000);
    return time <= 8640000000000000 ? time : Infinity;
  }
  const initial = utc.getTime();
  if (i.unit === "M" || i.unit === "Y") {
    // Clamp to the last day only in short months, never drift the anchor.
    const date = utc.getUTCDate();
    utc.setUTCMonth(
      utc.getUTCMonth() + steps * (i.unit === "Y" ? 12 : 1) + 1,
      0
    );
    utc.setUTCDate(Math.min(utc.getUTCDate(), date));
  } else {
    let offset = i.unit === "W" ? steps * 7 : steps;
    if (i.days?.length) {
      const first = i.days.filter((d) => d >= day);
      const n = index - first.length;
      offset =
        n < 0
          ? first.at(index)! - day
          : (Math.floor(n / i.days.length) + 1) * 7 * i.every +
            i.days[n % i.days.length]! -
            day;
    }
    utc.setUTCDate(utc.getUTCDate() + offset);
  }
  if (!Number.isFinite(utc.getTime()) || utc.getUTCFullYear() > 9999) {
    return Infinity;
  }
  return zone
    ? epoch + utc.getTime() - initial
    : Date.parse(utc.toISOString().slice(0, 19));
};
// Seek past missed runs in logarithmic time, including after long absences.
export const seek = (i: Interval, from: number, at: number): number => {
  if (occurrence(i, from) >= at) {
    return from;
  }
  let lo = from;
  let hi = lo + 1;
  while (occurrence(i, hi) < at) {
    hi = from + (hi - from) * 2;
  }
  while (hi - lo > 1) {
    const mid = Math.floor((hi + lo) / 2);
    if (occurrence(i, mid) < at) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return hi;
};

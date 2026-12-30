import {openDB, type DBSchema} from "idb";
import {useEffect, useRef, useState} from "react";
import {type Settings, decoders} from "../model";
import type {NfmMonitorConfig} from "../presets/model";
import {occurrence, seek, type Interval} from "./interval";
import type {RecordingKind} from "./model";
import {storageError} from "../library/storage";

export interface SchedulesState {
  list: Schedule[];
  error: string;
  save: (plan: Schedule, remove?: boolean) => Promise<void>;
}

export interface Target {
  settings: Settings;
  monitor: NfmMonitorConfig | null;
  generated: boolean;
}
export const hasAudio = (target: Target): boolean =>
  !!decoders
    .find((d) => d.id === target.settings.decoder)
    ?.outputs.includes("audio");
export interface Schedule extends Target {
  id: string;
  version: number;
  name: string;
  kind: RecordingKind;
  folder?: string | undefined;
  interval: Interval;
  cursor: number;
  paused: boolean;
  last?: {at: number; status: string; running?: boolean} | undefined;
}
interface ScheduleDB extends DBSchema {
  recordings: {key: string; value: Schedule};
}
const database = () =>
  openDB<ScheduleDB>("spectrum-schedules", 1, {
    upgrade(db) {
      db.createObjectStore("recordings", {keyPath: "id"});
    }
  });
export const nextTime = (s: Schedule): number =>
  s.paused ? Infinity : occurrence(s.interval, s.cursor);
export const due = (
  s: Schedule,
  now: number,
  ready: boolean
): (Schedule & {last: NonNullable<Schedule["last"]>}) | undefined => {
  const time = nextTime(s);
  if (time > now) {
    return;
  }
  // Only tolerate ordinary timer jitter. A suspended tab must not replay
  // yesterday's recording or consume the next slot in a tight series.
  const grace = Math.min(5000, s.interval.seconds * 1000);
  if (now - time >= grace) {
    const cursor = seek(s.interval, s.cursor, now - grace + 1);
    const count = cursor - s.cursor;
    return {
      ...s,
      cursor,
      last: {
        at: occurrence(s.interval, cursor - 1),
        status: "Missed " + count + " · no matching receiver or app unavailable"
      }
    };
  }
  if (ready) {
    return {
      ...s,
      cursor: s.cursor + 1,
      last: {at: time, status: "Recording…", running: true}
    };
  }
};

// Versioned read/write in one transaction. Only the winning tab may tune.
// Persist the cursor before starting, so a reload cannot claim the same run.
export const changeSchedule = async (
  value: Schedule,
  remove = false
): Promise<Schedule | undefined> => {
  const db = await database();
  try {
    const tx = db.transaction("recordings", "readwrite");
    const old = await tx.store.get(value.id);
    if ((old?.version ?? 0) !== value.version) {
      return;
    }
    const next = {...value, version: value.version + 1};
    if (remove) {
      await tx.store.delete(next.id);
    } else {
      await tx.store.put(next);
    }
    await tx.done;
    return next;
  } finally {
    db.close();
  }
};

export const useSchedules = (
  source: "live" | "test" | null,
  run: (s: Schedule) => Promise<string>
): SchedulesState => {
  const [list, setList] = useState<Schedule[]>([]);
  const [error, setError] = useState("");
  const context = useRef({source, run});
  context.current = {source, run};
  const channel = useRef<BroadcastChannel | null>(null);
  const generation = useRef(0);
  const mounted = useRef(false);
  const fail = (e: unknown) => {
    if (mounted.current) {
      setError(storageError(e));
    }
  };
  const reload = async () => {
    if (!mounted.current) {
      return;
    }
    const ticket = ++generation.current;
    const db = await database();
    try {
      if (ticket !== generation.current) {
        return;
      }
      const items = await db.getAll("recordings");
      if (ticket === generation.current) {
        setList(
          items.sort(
            (a, b) => nextTime(a) - nextTime(b) || a.name.localeCompare(b.name)
          )
        );
      }
    } finally {
      db.close();
    }
  };
  const update = async (plan: Schedule, remove = false) => {
    const saved = await changeSchedule(plan, remove);
    if (saved) {
      channel.current?.postMessage("changed");
    }
    await reload();
    return saved;
  };
  useEffect(() => {
    if (typeof indexedDB === "undefined") {
      return;
    }
    mounted.current = true;
    const notify = () => void reload().catch(fail);
    const bus =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("spectrum-schedules")
        : null;
    channel.current = bus;
    if (bus) {
      bus.onmessage = notify;
    }
    window.addEventListener("focus", notify);
    notify();
    return () => {
      mounted.current = false;
      generation.current++;
      channel.current = null;
      bus?.close();
      window.removeEventListener("focus", notify);
    };
  }, []);
  const pending = useRef(new Set<string>());
  useEffect(() => {
    let timer: number | undefined;
    let disposed = false;
    const check = async (plan: Schedule, now: number) => {
      if (pending.current.has(plan.id)) {
        return;
      }
      const expected = plan.generated ? "test" : "live";
      const next = due(plan, now, context.current.source === expected);
      if (!next) {
        return;
      }
      pending.current.add(plan.id);
      try {
        const saved = await update(next);
        if (!saved?.last?.running) {
          return;
        }
        let status: string;
        try {
          if (!mounted.current || context.current.source !== expected) {
            throw Error("Receiver changed.");
          }
          status = await context.current.run(saved);
        } catch (e) {
          status = "Skipped · " + storageError(e);
        }
        await update({...saved, last: {at: saved.last.at, status}});
      } finally {
        pending.current.delete(plan.id);
      }
    };
    const tick = () => {
      if (disposed) {
        return;
      }
      const now = Date.now();
      let wait = Infinity;
      for (const plan of list) {
        const remaining = nextTime(plan) - now;
        if (remaining <= 0) {
          void check(plan, now).catch(fail);
        }
        wait = Math.min(wait, remaining <= 0 ? 1000 : remaining);
      }
      if (isFinite(wait)) {
        timer = window.setTimeout(tick, Math.min(wait, 60000));
      }
    };
    tick();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [list, source]);
  return {
    list,
    error,
    save: async (plan: Schedule, remove = false) => {
      setError("");
      if (!(await update(plan, remove))) {
        throw Error(
          "Schedule changed in another tab. Reopen it and try again."
        );
      }
    }
  };
};

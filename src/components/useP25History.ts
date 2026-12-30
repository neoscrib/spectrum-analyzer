import {required} from "../required.ts";
import {useEffect, useRef, useState} from "react";
import {loadSeen, seenKey} from "../p25/profiles";
import {updateCallHistory, type RecentCall} from "../p25/recent-calls";
import type {SeenTalkgroup, P25Config, P25Feed} from "../p25/model";

export interface P25HistoryState {
  seen: SeenTalkgroup[];
  network: {
    system: number;
    wacn: number;
    nac: number;
    rfss: number;
    site: number;
  };
  recentCalls: RecentCall[];
}

interface P25HistoryOptions {
  config: P25Config;
  test: boolean;
  legacy: boolean;
  generation: number;
  feed: P25Feed;
}

export const useP25History = ({
  config,
  test,
  legacy,
  generation,
  feed
}: P25HistoryOptions): P25HistoryState => {
  const primary = required(config.controls[0], "P25 control channel");
  const [seen, setSeen] = useState<SeenTalkgroup[]>(() =>
    test ? [] : loadSeen(primary, legacy)
  );
  const seenRef = useRef(seen);
  seenRef.current = seen;
  const [recentCalls, setRecentCalls] = useState<RecentCall[]>([]);
  const [network, setNetwork] = useState({
    system: 0,
    wacn: 0,
    nac: 0,
    rfss: 0,
    site: 0
  });
  useEffect(() => {
    setSeen(test ? [] : loadSeen(primary, legacy));
  }, [primary, legacy, test]);
  useEffect(() => {
    setRecentCalls([]);
    setNetwork({system: 0, wacn: 0, nac: 0, rfss: 0, site: 0});
  }, [generation, test]);
  useEffect(() => {
    // Events are batched. Anchor their sample times to the most recent
    // receiver timestamp, and only assign UTC when a transmission starts.
    const sessionStartMs = Date.now() - (feed.status?.seconds ?? 0) * 1000;
    setRecentCalls((old) =>
      updateCallHistory(old, feed.events, sessionStartMs, feed.status?.calls)
    );
    if (!feed.events.length) {
      return;
    }
    const relevant = feed.events.filter((e) => e.talkgroup > 0);
    if (relevant.length) {
      setSeen((previous) => {
        const map = new Map(previous.map((r) => [r.id, r]));
        for (const e of relevant) {
          const old = map.get(e.talkgroup);
          map.set(e.talkgroup, {
            id: e.talkgroup,
            count: (old?.count ?? 0) + (e.kind === "grant" ? 1 : 0),
            lastSeen: Date.now(),
            frequency: e.frequency || old?.frequency || 0,
            source: e.source || old?.source || 0,
            encrypted: e.encrypted,
            message: e.message
          });
        }
        return [...map.values()]
          .sort((a, b) => a.lastSeen - b.lastSeen)
          .slice(-2000);
      });
    }
    setNetwork((old) => {
      const n = {...old};
      for (const e of feed.events) {
        for (const key of ["system", "wacn", "nac", "rfss", "site"] as const) {
          const {[key]: value} = e;
          if (value) {
            Object.assign(n, {[key]: value});
          }
        }
      }
      return n;
    });
  }, [feed]);
  useEffect(() => {
    if (test) {
      return;
    }
    let previous: SeenTalkgroup[] | undefined;
    const flush = () => {
      if (!seenRef.current.length || previous === seenRef.current) {
        return;
      }
      try {
        localStorage.setItem(seenKey(primary), JSON.stringify(seenRef.current));
        previous = seenRef.current;
      } catch {
        /* Storage optional. */
      }
    };
    const timer = setInterval(flush, 1000);
    window.addEventListener("pagehide", flush);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [test, primary]);

  return {
    seen,
    network,
    recentCalls
  };
};

import type {NxdnSpeechPreferences} from "../nxdn/speech";
import type {NxdnBatch} from "../nxdn/model";
import {parseRecord, isRecord} from "../json";
import {useEffect, useMemo, useState} from "react";
import {type DmrBatch, type DmrCall, type DmrControls} from "../dmr/model";
import {audibleTalkgroup, DEFAULT_P25_MIX} from "../p25/audio";

import {validRadioId} from "../p25/radio-aliases";
import {P25RadioAliasProvider} from "./P25RadioAliasProvider";
import {DmrNowPlaying} from "./DmrNowPlaying";
import {DmrRecentCalls} from "./DmrRecentCalls";
import {DmrGroups} from "./DmrGroups";
import {channelMHz} from "./dmr-format";

export type Preferences = Omit<DmrControls, "mix"> & {
  names: Record<number, string>;
};

const readPreferences = (storageKey: string): Preferences => {
  const prefs: Preferences = {
    defaultListen: true,
    privateCalls: true,
    names: {},
    listen: {}
  };
  try {
    const stored = parseRecord(localStorage.getItem(storageKey) ?? "{}");
    prefs.privateCalls = stored.privateCalls !== false;
    prefs.defaultListen = stored.defaultListen !== false;
    for (const [id, name] of Object.entries(
      isRecord(stored.names) ? stored.names : {}
    )) {
      if (validRadioId(+id) && typeof name === "string" && name.length <= 64) {
        prefs.names[+id] = name;
      }
    }
    for (const [id, enabled] of Object.entries(
      isRecord(stored.listen) ? stored.listen : {}
    )) {
      if (validRadioId(+id) && typeof enabled === "boolean") {
        prefs.listen[+id] = enabled;
      }
    }
  } catch {
    /* Storage may be disabled. */
  }
  return prefs;
};

const laneName = (lane: number) => {
  return lane <= 2 ? "Slot " + lane : "Phase " + (lane - 2);
};

interface IDmrVoiceProps {
  batch: DmrBatch | NxdnBatch | null;
  monitored?: number[] | undefined;
  channels?: number[] | undefined;
  playing: boolean;
  active: boolean;
  labels: Record<string, string>;
  onLabels: (labels: Record<string, string>) => void;
  onControls: (controls: DmrControls) => void;
  onSpeechPreferences?: (prefs: NxdnSpeechPreferences) => void;
}

export const DmrVoice: React.FC<IDmrVoiceProps> = ({
  batch,
  monitored,
  channels,
  active,
  playing,
  labels,
  onLabels,
  onControls,
  onSpeechPreferences
}) => {
  const storageKey = channels
    ? "spectrum.nxdn.voice.v1"
    : "spectrum.dmr.voice.v1";
  const [prefs, setPrefs] = useState(() => readPreferences(storageKey));
  const [mix, setMix] = useState(DEFAULT_P25_MIX);
  const {names, defaultListen, privateCalls, listen} = prefs;
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(prefs));
    } catch {
      /* Session only */
    }
  }, [prefs, storageKey]);
  useEffect(
    () => onControls({mix, defaultListen, privateCalls, listen}),
    [mix, defaultListen, privateCalls, listen, onControls]
  );
  useEffect(() => {
    onSpeechPreferences?.({...prefs, radios: labels});
  }, [onSpeechPreferences, prefs, labels]);
  const aliases = useMemo(
    () =>
      Object.entries(labels)
        .map(([id, name]) => ({id: Number(id), name, group: ""}))
        .filter((a) => validRadioId(a.id)),
    [labels]
  );
  const calls = batch?.calls ?? [];
  const capacity = batch?.capacity;
  const following = !!capacity?.following;
  const plan = (channels ?? monitored)?.join(",");
  useEffect(() => setMix(DEFAULT_P25_MIX), [following, plan]);
  const nameOf = (n: number) => {
    const hz = channels?.at(n - 1);
    if (hz !== undefined) {
      return (hz / 1e6).toFixed(5) + " MHz";
    }
    if (monitored) {
      const index = n > 16 ? n - 17 : n - 1;
      const carrier = monitored.at(Math.floor(index / 2));
      const label = n > 16 ? "Phase " : "Slot ";
      if (carrier !== undefined) {
        return channelMHz(carrier) + " MHz · " + label + ((index % 2) + 1);
      }
    }
    if (following) {
      if (n <= 16) {
        return "LSN " + n;
      }
      return "R" + Math.ceil((n - 16) / 2) + " phase " + (n % 2 ? 1 : 2);
    }
    return laneName(n);
  };
  const state = (c: DmrCall) => {
    if (c.Suppression) {
      return c.Suppression;
    }
    if (
      !(c.Group ? (listen[c.Target] ?? defaultListen) : privateCalls) ||
      !audibleTalkgroup(c.Lane, mix)
    ) {
      return "muted";
    }
    if (!c.bursts || batch?.fast) {
      return "receiving";
    }
    return playing ? "playing" : "paused";
  };

  return (
    <P25RadioAliasProvider
      fleet
      aliases={aliases}
      onChange={(a) =>
        onLabels(Object.fromEntries(a.map((x) => [x.id, x.name])))
      }
    >
      <div className="p25-panel dmr-voice">
        <DmrNowPlaying
          active={active}
          monitored={monitored}
          calls={calls}
          batch={batch}
          channels={channels}
          playing={playing}
          mix={mix}
          setMix={setMix}
          nameOf={nameOf}
          state={state}
          names={names}
        />
        <DmrRecentCalls
          calls={calls}
          batch={batch}
          channels={channels}
          nameOf={nameOf}
          following={following}
          names={names}
        />
        <DmrGroups
          calls={calls}
          batch={batch}
          channels={channels}
          names={names}
          listen={listen}
          defaultListen={defaultListen}
          setPrefs={setPrefs}
          prefs={prefs}
          privateCalls={privateCalls}
        />
      </div>
    </P25RadioAliasProvider>
  );
};

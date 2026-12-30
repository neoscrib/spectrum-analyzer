import {parseRecord, isRecord} from "../json";
import {useEffect, useMemo, useState} from "react";
import {type DmrBatch, type DmrCall, type DmrControls} from "../dmr/model";
import {audibleTalkgroup, DEFAULT_P25_MIX} from "../p25/audio";

import {validRadioId} from "../p25/radio-aliases";
import {P25RadioAliasProvider} from "./P25RadioAliasProvider";
import {DmrNowPlaying} from "./DmrNowPlaying";
import {DmrRecentCalls} from "./DmrRecentCalls";
import {DmrGroups} from "./DmrGroups";

const storageKey = "spectrum.dmr.voice.v1";

export type Preferences = Omit<DmrControls, "mix"> & {
  names: Record<number, string>;
};

const readPreferences = (): Preferences => {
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
  batch: DmrBatch | null;
  playing: boolean;
  active: boolean;
  labels: Record<string, string>;
  onLabels: (labels: Record<string, string>) => void;
  onControls: (controls: DmrControls) => void;
}

export const DmrVoice: React.FC<IDmrVoiceProps> = ({
  batch,
  active,
  playing,
  labels,
  onLabels,
  onControls
}) => {
  const [prefs, setPrefs] = useState(readPreferences);
  const [mix, setMix] = useState(DEFAULT_P25_MIX);
  const {names, defaultListen, privateCalls, listen} = prefs;
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(prefs));
    } catch {
      /* Session only */
    }
  }, [prefs]);
  useEffect(
    () => onControls({mix, defaultListen, privateCalls, listen}),
    [mix, defaultListen, privateCalls, listen, onControls]
  );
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
  useEffect(() => setMix(DEFAULT_P25_MIX), [following]);
  const nameOf = (n: number) => {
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
          calls={calls}
          batch={batch}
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
          nameOf={nameOf}
          following={following}
          names={names}
        />
        <DmrGroups
          calls={calls}
          batch={batch}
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

import {own} from "../own";
import {useEffect, useMemo, useState} from "react";
import {
  receiveUTC,
  suppressionLabels,
  type DmrBatch,
  type DmrCall,
  type DmrControls
} from "../dmr/model";
import {audibleTalkgroup, DEFAULT_P25_MIX} from "../p25/audio";
import {callLabels} from "../p25/now-playing";
import {validRadioId} from "../p25/radio-aliases";
import {CallAudioControls} from "./CallAudioControls";
import {P25RadioAliasProvider, P25RadioId} from "./P25RadioAlias";

const labelsByState = {...callLabels, ...suppressionLabels};
const storageKey = "spectrum.dmr.voice.v1";
type Preferences = Omit<DmrControls, "mix"> & {names: Record<number, string>};
function readPreferences(): Preferences {
  const prefs: Preferences = {
    defaultListen: true,
    privateCalls: true,
    names: {},
    listen: {}
  };
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    prefs.privateCalls = stored.privateCalls !== false;
    prefs.defaultListen = stored.defaultListen !== false;
    for (const [id, name] of Object.entries(stored.names ?? {})) {
      if (validRadioId(+id) && typeof name === "string" && name.length <= 64) {
        prefs.names[+id] = name;
      }
    }
    for (const [id, enabled] of Object.entries(stored.listen ?? {})) {
      if (validRadioId(+id) && typeof enabled === "boolean") {
        prefs.listen[+id] = enabled;
      }
    }
  } catch {
    /* Storage may be disabled. */
  }
  return prefs;
}
function laneName(lane: number) {
  return lane <= 2 ? "Slot " + lane : "Phase " + (lane - 2);
}
function Target({call}: {call: DmrCall}) {
  return call.Group ? <>TG {call.Target}</> : <P25RadioId id={call.Target} />;
}
function Caller({call}: {call: DmrCall}) {
  return (
    <>
      <P25RadioId id={call.Source} />
      {call.Alias && <small className="p25-call-mode">{call.Alias}</small>}
    </>
  );
}

interface Props {
  batch: DmrBatch | null;
  playing: boolean;
  active: boolean;
  labels: Record<string, string>;
  onLabels: (labels: Record<string, string>) => void;
  onControls: (controls: DmrControls) => void;
}
export function DmrVoice({
  batch,
  active,
  playing,
  labels,
  onLabels,
  onControls
}: Props) {
  const [prefs, setPrefs] = useState(readPreferences);
  const [mix, setMix] = useState(DEFAULT_P25_MIX);
  const [newId, setNewId] = useState("");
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
  const current = active ? calls.filter((c) => !c.End) : [];
  const groups = Array.from(
    new Set([
      ...calls.filter((c) => c.Group).map((c) => c.Target),
      ...(batch?.capacity?.activity ?? [])
        .filter((a) => a.Group)
        .map((a) => a.Target),
      ...Object.keys(names).map(Number),
      ...Object.keys(listen).map(Number)
    ])
  )
    .filter(validRadioId)
    .sort((a, b) => a - b);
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
  let lanes;
  if (following) {
    lanes = Array.from(
      new Set([
        ...capacity.monitored.flatMap((r) => [r.number * 2 - 1, r.number * 2]),
        ...current.map((c) => c.Lane)
      ])
    );
  } else if (current.some((c) => !c.slot)) {
    lanes = current.map((c) => c.Lane).sort((a, b) => a - b);
  } else {
    lanes = [1, 2];
  }
  function state(c: DmrCall) {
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
  }
  const audioStatus = () => {
    if (batch?.fast) {
      return "Fast replay skips audio. Turn off “Process as fast as possible” to listen.";
    }
    if (following) {
      if (playing) {
        return "Listening on all mapped slots in capture.";
      }
      return "Select Play audio to hear clear calls on mapped slots.";
    }
    if (playing) {
      return "Listening for clear voice on the tuned channel.";
    }
    return "Select Play audio to hear clear voice on both slots.";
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
        <section className="p25-now-playing" aria-label="Now Playing">
          <div className="p25-playback-heading">
            <h3>Now Playing</h3>
            {mix.solo !== null && (
              <button onClick={() => setMix({...mix, solo: null})}>
                Clear solo · {nameOf(mix.solo)}
              </button>
            )}
            <button onClick={() => setMix(DEFAULT_P25_MIX)}>Reset mix</button>
          </div>
          <div className="p25-table-scroll">
            <table aria-label="Active DMR channels">
              <thead>
                <tr>
                  {[
                    "Channel",
                    "Destination",
                    "Alias",
                    "Radio",
                    "Status",
                    "Audio"
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lanes.map((lane) => {
                  const c = current.find((x) => x.Lane === lane);
                  const status = c && state(c);
                  const name = nameOf(lane);
                  const rest =
                    active &&
                    following &&
                    capacity.locked &&
                    capacity.rest === lane &&
                    !c;
                  const ad =
                    active && following
                      ? capacity.activity.find((a) => a.LSN === lane)
                      : undefined;
                  const frequency =
                    c?.frequency ??
                    capacity?.monitored.find(
                      (r) => r.number === Math.ceil(lane / 2)
                    )?.hz;
                  const renderTarget = () => {
                    if (c) {
                      return <Target call={c} />;
                    }
                    if (ad) {
                      return (ad.Group ? "TG " : "Radio ") + ad.Target;
                    }
                    return "—";
                  };
                  const callLabel = () => {
                    if (c) {
                      if (c.Group) {
                        return names[c.Target] || "Unlisted talkgroup";
                      }
                      return "Individual";
                    }
                    return "—";
                  };
                  const slotStatus = () => {
                    if (rest) {
                      return "Rest";
                    }
                    if (status) {
                      return own(labelsByState, status);
                    }
                    if (ad) {
                      return "Announced";
                    }
                    if (active) {
                      return "Idle";
                    }
                    return "Stopped";
                  };
                  return (
                    <tr key={lane}>
                      <td>
                        {name}
                        {following && frequency && (
                          <small className="p25-call-mode">
                            {(frequency / 1e6).toFixed(5)} MHz
                          </small>
                        )}
                        {c?.color !== undefined && (
                          <small className="p25-call-mode">CC {c.color}</small>
                        )}
                      </td>
                      <td>{renderTarget()}</td>
                      <td className="p25-now-alias">{callLabel()}</td>
                      <td>{c ? <Caller call={c} /> : "—"}</td>
                      <td>
                        <span
                          className="p25-call-state"
                          title={c?.Reason}
                          data-state={rest ? "control" : status}
                        >
                          {slotStatus()}
                        </span>
                        {c?.Emergency && (
                          <small className="p25-call-mode">Emergency</small>
                        )}
                      </td>
                      <td>
                        <CallAudioControls
                          id={lane}
                          label={name.toLowerCase()}
                          mix={mix}
                          onMix={setMix}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="caption">
            {audioStatus()}{" "}
            {current.some((c) => !c.slot) &&
              "Phase indicates alternating bursts while slot numbers are unknown."}
          </p>
        </section>
        <section className="p25-history" aria-label="Recent calls">
          <h3>
            Recent calls <span>· {calls.length}</span>
          </h3>
          <div className="p25-table-scroll">
            <table aria-label="Recent DMR calls">
              <thead>
                <tr>
                  {[
                    batch?.referenceTime ? "Time (UTC)" : "Time (session)",
                    "Channel",
                    "CC",
                    "Destination",
                    "Alias",
                    "Radio",
                    "Duration",
                    "Voice"
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {calls.map((c) => {
                  const utc = receiveUTC(batch?.referenceTime, c.start);
                  const privacyLabel = () => {
                    if (c.Suppression) {
                      return suppressionLabels[c.Suppression];
                    }
                    if (c.bursts) {
                      return "Unencrypted";
                    }
                    return "Header only";
                  };
                  return (
                    <tr key={c.ID}>
                      <td title={utc}>
                        {utc
                          ? utc.slice(11, 19) + "Z"
                          : c.start.toFixed(1) + " s"}
                      </td>
                      <td>
                        {nameOf(c.Lane)}
                        {following &&
                          " · " + (c.frequency / 1e6).toFixed(5) + " MHz"}
                      </td>
                      <td>{c.color ?? "—"}</td>
                      <td>
                        <Target call={c} />
                      </td>
                      <td className="p25-history-alias">
                        {c.Group ? names[c.Target] || "—" : "Individual"}
                      </td>
                      <td>
                        <Caller call={c} />
                      </td>
                      <td>{(c.last - c.start).toFixed(1)} s</td>
                      <td title={c.Reason ?? c.concealed + " concealed frames"}>
                        {c.Emergency ? "Emergency · " : ""}
                        {privacyLabel()}
                      </td>
                    </tr>
                  );
                })}
                {!calls.length && (
                  <tr>
                    <td colSpan={8} className="p25-now-empty">
                      No calls received yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        <details className="p25-history">
          <summary>Talkgroups &amp; listening · {groups.length}</summary>
          <div className="dmr-listen">
            <label>
              <input
                type="checkbox"
                checked={defaultListen}
                onChange={(e) =>
                  setPrefs({...prefs, defaultListen: e.target.checked})
                }
              />{" "}
              Listen to unlisted talkgroups
            </label>
            <label>
              <input
                type="checkbox"
                checked={privateCalls}
                onChange={(e) =>
                  setPrefs({...prefs, privateCalls: e.target.checked})
                }
              />{" "}
              Individual calls
            </label>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (validRadioId(+newId)) {
                  setPrefs({
                    ...prefs,
                    names: {...names, [+newId]: names[+newId] ?? ""}
                  });
                  setNewId("");
                }
              }}
            >
              <input
                aria-label="Talkgroup ID"
                placeholder="Talkgroup ID"
                type="number"
                min="1"
                max="16777215"
                required
                value={newId}
                onChange={(e) => setNewId(e.target.value)}
              />
              <button>Add talkgroup</button>
            </form>
          </div>
          {!!groups.length && (
            <div className="p25-table-scroll">
              <table aria-label="DMR talkgroups">
                <thead>
                  <tr>
                    <th>Talkgroup</th>
                    <th>Alias</th>
                    <th>Listen</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {groups.map((id) => (
                    <tr key={id}>
                      <td>{id}</td>
                      <td>
                        <input
                          aria-label={"Alias for talkgroup " + id}
                          value={own(names, id) ?? ""}
                          placeholder="Add alias"
                          maxLength={64}
                          onChange={(e) =>
                            setPrefs({
                              ...prefs,
                              names: {...names, [id]: e.target.value}
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={"Listen to talkgroup " + id}
                          checked={own(listen, id) ?? defaultListen}
                          onChange={(e) =>
                            setPrefs({
                              ...prefs,
                              listen: {...listen, [id]: e.target.checked}
                            })
                          }
                        />
                      </td>
                      <td>
                        <button
                          disabled={
                            own(names, id) === undefined &&
                            own(listen, id) === undefined
                          }
                          onClick={() => {
                            const next = {
                              ...prefs,
                              names: {...names},
                              listen: {...listen}
                            };
                            Reflect.deleteProperty(next.names, id);
                            Reflect.deleteProperty(next.listen, id);
                            setPrefs(next);
                          }}
                        >
                          Reset
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </details>
      </div>
    </P25RadioAliasProvider>
  );
}

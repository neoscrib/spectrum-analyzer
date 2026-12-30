import type {NxdnBatch} from "../nxdn/model";
import {Summary} from "./Summary";
import {own} from "../own";
import {useState} from "react";
import type {DmrBatch, DmrCall} from "../dmr/model";
import {validRadioId} from "../p25/radio-aliases";
import type {Preferences} from "./DmrVoice";

interface IDmrGroupsProps {
  calls: DmrCall[];
  batch: DmrBatch | NxdnBatch | null;
  channels?: number[] | undefined;
  names: Record<number, string>;
  listen: Record<number, boolean>;
  defaultListen: boolean;
  setPrefs: React.Dispatch<React.SetStateAction<Preferences>>;
  prefs: Preferences;
  privateCalls: boolean;
}

export const DmrGroups: React.FC<IDmrGroupsProps> = ({
  calls,
  batch,
  channels,
  names,
  listen,
  defaultListen,
  setPrefs,
  prefs,
  privateCalls
}) => {
  const [newId, setNewId] = useState("");
  const maxId = channels ? 65535 : 16777215;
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
    .filter((id) => validRadioId(id) && id <= maxId)
    .sort((a, b) => a - b);

  return (
    <details className="p25-history">
      <Summary>Talkgroups &amp; listening · {groups.length}</Summary>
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
            if (validRadioId(+newId) && +newId <= maxId) {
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
            max={maxId}
            required
            value={newId}
            onChange={(e) => setNewId(e.target.value)}
          />
          <button>Add talkgroup</button>
        </form>
      </div>
      {!!groups.length && (
        <div className="p25-table-scroll">
          <table aria-label={channels ? "NXDN talkgroups" : "DMR talkgroups"}>
            <thead>
              <tr>
                <th>Talkgroup</th>
                <th>Alias</th>
                <th>Listen</th>
                <th aria-label="Actions" />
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
  );
};

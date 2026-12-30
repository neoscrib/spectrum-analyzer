import {useEffect, useMemo, useState} from "react";
import {
  mergeAliases,
  ruleKey,
  validId,
  type SeenTalkgroup,
  type TalkgroupRule,
  type P25Config
} from "../p25/model";
import {P25TalkgroupTable} from "./P25TalkgroupTable";

interface IP25TalkgroupsProps {
  seen: SeenTalkgroup[];
  config: P25Config;
  resolve: (id: number) => TalkgroupRule | undefined;
  onChange: React.Dispatch<React.SetStateAction<P25Config>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  test: boolean;
  audioGroups: Set<number>;
}

export const P25Talkgroups: React.FC<IP25TalkgroupsProps> = ({
  seen,
  config,
  resolve,
  onChange,
  setError,
  test,
  audioGroups
}) => {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [newId, setNewId] = useState("");
  const [newName, setNewName] = useState("");
  const rows = useMemo(() => {
    const map = new Map(config.rules.map((r) => [ruleKey(r), r]));
    for (const s of seen) {
      if (!map.has(`${s.id}:${s.id}`)) {
        const r = resolve(s.id);
        map.set(`${s.id}:${s.id}`, {
          id: s.id,
          name: r?.name ?? "",
          group: r?.group ?? "",
          listen: r?.listen,
          origin: r?.origin ?? "manual"
        });
      }
    }
    return [...map.values()]
      .filter((r) =>
        `${r.id} ${r.max ?? ""} ${r.name} ${r.group}`
          .toLowerCase()
          .includes(query.toLowerCase())
      )
      .sort((a, b) => a.id - b.id || (a.max ?? a.id) - (b.max ?? b.id));
  }, [config.rules, seen, resolve, query]);
  useEffect(
    () =>
      setPage((p) => Math.min(p, Math.max(0, Math.ceil(rows.length / 30) - 1))),
    [rows.length]
  );
  const add = () => {
    const id = Number(newId);
    if (!validId(id)) {
      setError("Enter a talkgroup ID from 1 to 65535.");
      return;
    }
    try {
      const rules = mergeAliases(config.rules, [
        {id, name: newName.trim(), group: "", origin: "manual"}
      ]);
      onChange((c) => ({...c, rules}));
      setQuery(String(id));
      setPage(0);
      setNewId("");
      setNewName("");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <div className="p25-policy">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={config.defaultListen}
            onChange={(e) =>
              onChange((c) => ({...c, defaultListen: e.target.checked}))
            }
          />{" "}
          Listen to unlisted talkgroups
        </label>
        <button
          onClick={() =>
            onChange((c) => ({
              ...c,
              defaultListen: true,
              rules: c.rules.map(({listen: _listen, ...r}) => r)
            }))
          }
        >
          Listen all
        </button>
        <button
          onClick={() =>
            onChange((c) => ({
              ...c,
              defaultListen: false,
              rules: c.rules.map(({listen: _listen, ...r}) => r)
            }))
          }
        >
          Mute all
        </button>
      </div>
      <div className="p25-search">
        <input
          aria-label="Search talkgroups"
          placeholder="Search ID, alias, or group…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
        <span>
          {rows.length} entries · {seen.length} observed
          {test ? " in test" : ""}
        </span>
      </div>
      <P25TalkgroupTable
        seen={seen}
        onChange={onChange}
        rows={rows}
        page={page}
        audioGroups={audioGroups}
        config={config}
      />
      {rows.length > 30 && (
        <div className="p25-pagination">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            Previous
          </button>
          <span>
            Page {page + 1} / {Math.ceil(rows.length / 30)}
          </span>
          <button
            disabled={(page + 1) * 30 >= rows.length}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      )}
      <form
        className="p25-add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          aria-label="New talkgroup ID"
          placeholder="Talkgroup ID"
          type="number"
          min="1"
          max="65535"
          value={newId}
          onChange={(e) => setNewId(e.target.value)}
          required
        />
        <input
          aria-label="New talkgroup alias"
          placeholder="Alias (optional)"
          maxLength={240}
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button type="submit">Add / update</button>
      </form>
    </>
  );
};

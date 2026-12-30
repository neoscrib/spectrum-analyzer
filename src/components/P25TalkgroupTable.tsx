import {useMemo} from "react";
import {P25RadioId} from "./P25RadioId";
import {encryptionLabel} from "../p25/encryption";
import {mhz} from "../p25/recent-calls";
import {
  ruleKey,
  type SeenTalkgroup,
  type TalkgroupRule,
  type P25Config
} from "../p25/model";

interface IP25TalkgroupTableProps {
  seen: SeenTalkgroup[];
  onChange: React.Dispatch<React.SetStateAction<P25Config>>;
  rows: TalkgroupRule[];
  page: number;
  audioGroups: Set<number>;
  config: P25Config;
}

export const P25TalkgroupTable: React.FC<IP25TalkgroupTableProps> = ({
  seen,
  onChange,
  rows,
  page,
  audioGroups,
  config
}) => {
  const seenById = useMemo(() => new Map(seen.map((r) => [r.id, r])), [seen]);
  const update = (r: TalkgroupRule, patch: Partial<TalkgroupRule>) =>
    onChange((c) => {
      const index = c.rules.findIndex((item) => ruleKey(item) === ruleKey(r));
      const rule = {...r, ...patch};
      return {
        ...c,
        rules:
          index < 0
            ? [...c.rules, rule]
            : c.rules.map((item, i) => (i === index ? rule : item))
      };
    });

  return (
    <div className="p25-table-scroll">
      <table className="p25-table">
        <thead>
          <tr>
            <th>Listen</th>
            <th>Talkgroup</th>
            <th>Alias / group</th>
            <th>Last activity</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(page * 30, page * 30 + 30).map((r) => {
            const s = r.max === undefined ? seenById.get(r.id) : undefined;
            const id = r.max === undefined ? String(r.id) : `${r.id}–${r.max}`;
            const aliasSource = () => {
              if (r.origin === "local") {
                return "Local reference alias";
              }
              if (r.origin === "radioreference") {
                return "RadioReference";
              }
              if (r.origin === "import") {
                return "Imported playlist";
              }
              return "Custom / observed";
            };
            return (
              <tr
                key={ruleKey(r)}
                className={audioGroups.has(r.id) ? "p25-playing" : ""}
              >
                <td>
                  <input
                    aria-label={`Listen to ${id}`}
                    type="checkbox"
                    checked={r.listen ?? config.defaultListen}
                    onChange={(e) => update(r, {listen: e.target.checked})}
                  />
                </td>
                <td className="p25-id">
                  {id}
                  <small>{s ? `${s.count} grants` : ""}</small>
                </td>
                <td>
                  <input
                    aria-label={`Alias for ${id}`}
                    placeholder={`Talkgroup ${id}`}
                    maxLength={240}
                    value={r.name}
                    onChange={(e) =>
                      update(r, {name: e.target.value, origin: "manual"})
                    }
                  />
                  <input
                    className="p25-group"
                    aria-label={`Group for ${id}`}
                    placeholder="Group"
                    maxLength={240}
                    value={r.group}
                    onChange={(e) =>
                      update(r, {group: e.target.value, origin: "manual"})
                    }
                  />
                  <small>{aliasSource()}</small>
                </td>
                <td>
                  {s ? (
                    <>
                      <span>{mhz(s.frequency)} MHz</span>
                      <small>
                        {encryptionLabel(s.encrypted ?? null)}
                        {s.source ? (
                          <>
                            {" "}
                            · radio <P25RadioId id={s.source} />
                          </>
                        ) : null}
                      </small>
                      <small>{s.message}</small>
                    </>
                  ) : (
                    <span className="muted">Not observed</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!rows.length && (
        <p className="caption">
          No matching talkgroups. New IDs appear as control messages arrive.
        </p>
      )}
    </div>
  );
};

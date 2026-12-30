import {Summary} from "./Summary";
import {isRecord} from "../json";
import {useEffect, useRef, useState} from "react";
import {mergeAliases, validateRules, type P25Config} from "../p25/model";

interface IP25DirectoryProps {
  config: P25Config;
  setError: React.Dispatch<React.SetStateAction<string>>;
  onChange: React.Dispatch<React.SetStateAction<P25Config>>;
  setNotice: React.Dispatch<React.SetStateAction<string>>;
}

export const P25Directory: React.FC<IP25DirectoryProps> = ({
  config,
  setError,
  onChange,
  setNotice
}) => {
  const configRef = useRef(config);
  configRef.current = config;
  const [apiConfigured, setApiConfigured] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  useEffect(() => {
    void fetch("/api/p25/aliases")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: unknown) =>
        setApiConfigured(isRecord(d) && d.configured === true)
      )
      .catch(() => {});
  }, []);
  const lookup = async () => {
    setLookupBusy(true);
    setError("");
    try {
      if (!navigator.onLine) {
        throw Error(
          "RadioReference lookup needs an internet connection. Your saved aliases are still available."
        );
      }
      const response = await fetch("/api/p25/aliases", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          username,
          password,
          system: config.directoryId
        })
      });
      const data: unknown = await response.json();
      if (!isRecord(data)) {
        throw Error("Invalid alias directory response.");
      }
      if (!response.ok) {
        throw Error(
          typeof data.error === "string" ? data.error : "Alias lookup failed."
        );
      }
      if (data.system !== configRef.current.directoryId) {
        throw Error("The directory response belongs to a different system.");
      }
      validateRules(data.rules);
      const rules = mergeAliases(configRef.current.rules, data.rules);
      onChange((c) => ({...c, rules}));
      setNotice(
        `Loaded ${data.rules.length} RadioReference aliases. Your custom names and listen choices were kept.`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUsername("");
      setPassword("");
      setLookupBusy(false);
    }
  };

  return (
    <details className="p25-directory">
      <Summary>Alias directory · RadioReference</Summary>
      <p className="caption">
        Enter the numeric system ID from the RadioReference database URL. Lookup
        requires a Premium account and an approved application key on the
        server. Saved aliases work offline.
      </p>
      {apiConfigured ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void lookup();
          }}
        >
          <input
            aria-label="RadioReference system ID"
            type="number"
            min="1"
            max="2147483647"
            step="1"
            required
            placeholder="System ID"
            disabled={lookupBusy}
            value={config.directoryId ?? ""}
            onChange={(e) => {
              const id = e.target.valueAsNumber;
              onChange((c) => ({
                ...c,
                directoryId: Number.isInteger(id) ? id : undefined
              }));
            }}
          />
          <input
            aria-label="RadioReference username"
            autoComplete="off"
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
          <input
            aria-label="RadioReference password"
            autoComplete="off"
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button disabled={lookupBusy}>
            {lookupBusy ? "Looking up…" : "Look up aliases"}
          </button>
        </form>
      ) : (
        <p className="caption">
          To enable lookup, set <code>RR_APP_KEY</code> for the Go API and
          restart it. See{" "}
          <a
            href="https://support.radioreference.com/hc/en-us/articles/18844460198932-Database-Web-Service-API"
            target="_blank"
            rel="noreferrer"
          >
            RadioReference API requirements
          </a>
          .
        </p>
      )}
      <p className="caption">
        Lookup sends your login to RadioReference through this app’s server.
        Credentials are cleared after each request and are never saved in
        browser storage.
      </p>
    </details>
  );
};

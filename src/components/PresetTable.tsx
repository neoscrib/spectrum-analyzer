import type {Settings} from "../model";
import {
  toneLabel,
  type FrequencyPreset,
  type NfmMonitorConfig,
  type PresetBank,
  type NfmTelemetry
} from "../presets/model";

interface IPresetTableProps {
  bank: PresetBank;
  query: string;
  scan: boolean;
  status: NfmTelemetry | null;
  applied: NfmMonitorConfig | null;
  settings: Settings;
  pending: boolean;
  busy: boolean;
  updateBank: (presets: FrequencyPreset[]) => void;
  setError: React.Dispatch<React.SetStateAction<string>>;
  setScan: React.Dispatch<React.SetStateAction<boolean>>;
  onTune: (preset: FrequencyPreset) => Promise<boolean>;
  edit: (preset: FrequencyPreset) => void;
}

export const PresetTable: React.FC<IPresetTableProps> = ({
  bank,
  query,
  scan,
  status,
  applied,
  settings,
  pending,
  busy,
  updateBank,
  setError,
  setScan,
  onTune,
  edit
}) => {
  return (
    <div className="preset-table-scroll">
      <table className="preset-table">
        <thead>
          <tr>
            <th>Scan</th>
            <th>Channel / preset</th>
            <th>Frequency</th>
            <th>Decoder / filter</th>
            <th>Current window</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {bank.presets
            .filter((p) =>
              `${p.name} ${p.frequency / 1e6}`
                .toLowerCase()
                .includes(query.toLowerCase())
            )
            .map((p) => {
              let measured;
              if (scan && status?.windowKey === applied?.windowKey) {
                measured = status?.channels.find((c) => c.id === p.id);
              } else if (!scan && p.frequency === settings.channel) {
                measured = status?.channels[0];
              } else {
                measured = undefined;
              }
              const squelchLabel = () => {
                if (p.decoder === "nfm") {
                  if (p.squelch === null) {
                    return "Squelch off";
                  }
                  return `${p.squelch} dBFS`;
                }
                return "Tune individually";
              };
              const signalLabel = () => {
                if (!measured) {
                  return null;
                }
                if (measured.open) {
                  return "Open";
                }
                if (measured.carrier) {
                  return "Code mismatch";
                }
                return "Quiet";
              };
              return (
                <tr
                  key={p.id}
                  className={
                    scan && status?.selectedId === p.id ? "preset-selected" : ""
                  }
                >
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Scan ${p.name}`}
                      checked={p.enabled}
                      disabled={p.decoder !== "nfm" || pending || busy}
                      onChange={(e) => {
                        try {
                          updateBank(
                            bank.presets.map((old) =>
                              old.id === p.id
                                ? {...old, enabled: e.target.checked}
                                : old
                            )
                          );
                        } catch (e) {
                          setError(String(e));
                        }
                      }}
                    />
                  </td>
                  <td>
                    <button
                      className="preset-name-button"
                      aria-label={`Tune ${p.name}`}
                      disabled={busy || pending}
                      onClick={() => {
                        setScan(false);
                        void onTune(p);
                      }}
                    >
                      {p.name}
                    </button>
                    {p.tone && (
                      <small>
                        {p.tone.type === "ctcss"
                          ? `${p.tone.hz} Hz filter`
                          : `${p.tone.code}${p.tone.inverted ? "I" : "N"} filter`}
                      </small>
                    )}
                  </td>
                  <td className="mono">
                    {(p.frequency / 1e6).toFixed(4)}
                    <small>MHz</small>
                  </td>
                  <td>
                    {p.decoder.toUpperCase()} · {p.bandwidth / 1000} kHz
                    <small>{squelchLabel()}</small>
                  </td>
                  <td>
                    {measured ? (
                      <>
                        <span>
                          {signalLabel()} · {measured.level.toFixed(0)} dBFS
                        </span>
                        <small>{toneLabel(measured.ctcss, measured.dcs)}</small>
                      </>
                    ) : (
                      <span className="muted">
                        {scan ? "Not in current window" : "—"}
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="preset-row-actions">
                      <button
                        aria-label={`Tune ${p.name} frequency`}
                        disabled={busy || pending}
                        onClick={() => {
                          setScan(false);
                          void onTune(p);
                        }}
                      >
                        Tune
                      </button>
                      <button disabled={pending} onClick={() => edit(p)}>
                        Edit
                      </button>
                      <button
                        disabled={pending}
                        aria-label={`Delete ${p.name}`}
                        onClick={() =>
                          updateBank(
                            bank.presets.filter((old) => old.id !== p.id)
                          )
                        }
                      >
                        ×
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
      {!bank.presets.length && (
        <p className="caption">
          Save your current frequency or add a channel to this bank.
        </p>
      )}
    </div>
  );
};

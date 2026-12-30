import {decoders} from "../model";
import type {FrequencyPreset, PresetBank} from "../presets/model";
import {SquelchSelect} from "./SquelchSelect";
import {ToneSelect} from "./ToneSelect";

interface IPresetEditorProps {
  save: () => void;
  bank: PresetBank;
  editor: FrequencyPreset;
  setEditor: React.Dispatch<React.SetStateAction<FrequencyPreset | null>>;
  editFrequency: string;
  setEditFrequency: React.Dispatch<React.SetStateAction<string>>;
}

export const PresetEditor: React.FC<IPresetEditorProps> = ({
  save,
  bank,
  editor,
  setEditor,
  editFrequency,
  setEditFrequency
}) => {
  return (
    <form
      className="preset-editor"
      aria-label="Preset editor"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h3>
        {bank.presets.some((p) => p.id === editor.id)
          ? "Edit preset"
          : "Save frequency preset"}
      </h3>
      <div className="preset-editor-grid">
        <label className="preset-field">
          Preset name
          <input
            aria-label="Preset name"
            value={editor.name}
            maxLength={120}
            required
            onChange={(e) => setEditor({...editor, name: e.target.value})}
          />
        </label>
        <label className="preset-field">
          Frequency (MHz)
          <input
            aria-label="Preset frequency MHz"
            type="number"
            min="24"
            max="1766"
            step="0.0001"
            value={editFrequency}
            onChange={(e) => setEditFrequency(e.target.value)}
            required
          />
        </label>
        <label className="preset-field">
          Modulation
          <select
            aria-label="Preset modulation"
            value={editor.decoder}
            onChange={(e) => {
              const decoder = e.target.value as FrequencyPreset["decoder"];
              setEditor({
                ...editor,
                decoder,
                bandwidth: decoders.find((d) => d.id === decoder)!.requirements
                  .bandwidthHz
              });
            }}
          >
            {["nfm", "am", "wfm"].map((d) => (
              <option key={d} value={d}>
                {d.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <label className="preset-field">
          Filter width
          <select
            aria-label="Preset filter width"
            value={editor.bandwidth}
            onChange={(e) =>
              setEditor({...editor, bandwidth: Number(e.target.value)})
            }
          >
            {decoders
              .find((d) => d.id === editor.decoder)!
              .bandwidths.map((w) => (
                <option key={w} value={w}>
                  {w / 1000} kHz
                </option>
              ))}
          </select>
        </label>
        {editor.decoder === "nfm" && (
          <>
            <SquelchSelect
              value={editor.squelch}
              onChange={(squelch) => setEditor({...editor, squelch})}
              label="Preset squelch"
            />
            <label className="preset-field">
              FM deviation
              <select
                aria-label="Preset FM deviation"
                value={editor.deviation}
                onChange={(e) =>
                  setEditor({
                    ...editor,
                    deviation: Number(e.target.value)
                  })
                }
              >
                {[2500, 5000, 7500].map((v) => (
                  <option key={v} value={v}>
                    ±{v / 1000} kHz
                  </option>
                ))}
              </select>
            </label>
            <ToneSelect
              value={editor.tone}
              onChange={(tone) => setEditor({...editor, tone})}
              label="Preset code filter"
            />
          </>
        )}
      </div>
      <div className="preset-actions">
        <button className="preset-monitor" type="submit">
          Save preset
        </button>
        <button type="button" onClick={() => setEditor(null)}>
          Cancel
        </button>
      </div>
    </form>
  );
};

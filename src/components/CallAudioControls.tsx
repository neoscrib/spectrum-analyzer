import {own} from "../own";
import type {P25Mix} from "../p25/audio";

interface ICallAudioControlsProps {
  id: number;
  label: string;
  mix: P25Mix;
  onMix: (mix: P25Mix) => void;
}

export const CallAudioControls: React.FC<ICallAudioControlsProps> = ({
  id,
  label,
  mix,
  onMix
}) => {
  return (
    <div className="p25-call-audio">
      <button
        aria-label={`Mute audio for ${label}`}
        aria-pressed={mix.muted.includes(id)}
        onClick={() =>
          onMix({
            ...mix,
            muted: mix.muted.includes(id)
              ? mix.muted.filter((t) => t !== id)
              : [...mix.muted, id]
          })
        }
      >
        Mute
      </button>
      <button
        aria-label={`Solo ${label}`}
        aria-pressed={mix.solo === id}
        onClick={() =>
          onMix({
            ...mix,
            solo: mix.solo === id ? null : id,
            muted: mix.muted.filter((t) => t !== id)
          })
        }
      >
        Solo
      </button>
      <input
        type="range"
        min="0"
        max="100"
        value={Math.round((own(mix.gains, id) ?? 1) * 100)}
        aria-label={`Volume for ${label}`}
        title={`Volume ${Math.round((own(mix.gains, id) ?? 1) * 100)}%`}
        onChange={(e) =>
          onMix({
            ...mix,
            gains: {
              ...mix.gains,
              [id]: Number(e.target.value) / 100
            }
          })
        }
      />
      <select
        aria-label={`Pan for ${label}`}
        value={own(mix.pans, id) ?? 0}
        onChange={(e) =>
          onMix({
            ...mix,
            pans: {
              ...mix.pans,
              [id]: Number(e.target.value)
            }
          })
        }
      >
        <option value="-1">Left</option>
        <option value="0">Center</option>
        <option value="1">Right</option>
      </select>
    </div>
  );
};

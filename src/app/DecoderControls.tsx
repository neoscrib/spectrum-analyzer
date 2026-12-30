import {AudioLines, ChevronDown} from "lucide-react";
import {CollapsibleSection} from "../components/CollapsibleSection";
import {compatibility} from "../decoders";
import {decoders, type Settings} from "../model";
import {selectDecoder} from "../decoder-settings";
import {ChannelFields} from "./ChannelFields";
import {AudioModes} from "./AudioModes";
import {TrunkControls} from "./TrunkControls";
import {AudioControls} from "./AudioControls";
import {useAnalyzer} from "./useAnalyzer";

export const DecoderControls: React.FC = () => {
  const {
    hardware: {settings, busy, source, receiver},
    tuning: {apply},
    p25: {profiles}
  } = useAnalyzer();

  return (
    <CollapsibleSection
      className="panel decoder-panel"
      title="Decode as…"
      aria-label="Decode as…"
      header={
        <div className="panel-title">
          <h2>
            <AudioLines size={18} /> Decode as…
          </h2>
          <span className="chip wasm-chip">WASM</span>
        </div>
      }
    >
      <label className="field-label" htmlFor="decoder">
        Decoder
      </label>
      <div className="select-wrap full">
        <select
          id="decoder"
          value={settings.decoder}
          disabled={busy || source === "replay"}
          onChange={(e) => {
            const decoder = e.target.value as Settings["decoder"];
            void apply(selectDecoder(settings, decoder, profiles.lastControl));
          }}
        >
          {decoders.map((d) => (
            <option
              key={d.id}
              value={d.id}
              disabled={
                !!compatibility(d, {
                  ...receiver,
                  sampleRate: settings.sampleRate,
                  availableSampleRate: Math.min(
                    receiver.maxNativeRate ?? receiver.nativeRate,
                    settings.sampleRate
                  )
                })
              }
              title={
                compatibility(d, {
                  ...receiver,
                  sampleRate: settings.sampleRate,
                  availableSampleRate: Math.min(
                    receiver.maxNativeRate ?? receiver.nativeRate,
                    settings.sampleRate
                  )
                }) ?? undefined
              }
            >
              {d.name}
            </option>
          ))}
        </select>
        <ChevronDown size={15} />
      </div>
      <p className="decoder-description">
        {decoders.find((d) => d.id === settings.decoder)?.description}
      </p>
      {settings.decoder === "am" && (
        <p className="caption" style={{marginBottom: 16}}>
          Current tuner path: {(receiver.minHz / 1e6).toFixed(2)}–
          {(receiver.maxHz / 1e6).toFixed(2)} MHz. Selecting AM preserves your
          tuned frequency.
        </p>
      )}
      <fieldset
        disabled={
          settings.decoder === "none" ||
          settings.decoder === "adsb" ||
          settings.decoder === "gps" ||
          settings.decoder === "ais" ||
          settings.decoder === "goes" ||
          busy ||
          source === "replay"
        }
        className="decoder-fields"
      >
        <ChannelFields />
        <AudioModes />
        <TrunkControls />
      </fieldset>
      <AudioControls />
    </CollapsibleSection>
  );
};

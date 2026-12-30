import {required} from "../required.ts";
import {PresetPanel} from "../components/PresetPanel";
import {presetSettings} from "../presets/model";
import {SAMPLE_RATE} from "../model";
import {useAnalyzer} from "./useAnalyzer";

export const PresetControls: React.FC = () => {
  const {
    hardware: {
      settings,
      source,
      busy,
      recordLocked,
      settingsRef,
      active,
      rfDraft,
      radio,
      audio
    },
    signals: {nfmFeed, appliedMonitor, setAppliedMonitor},
    p25: {p25Generation},
    tuning: {apply},
    reception: {start}
  } = useAnalyzer();

  return (
    <PresetPanel
      settings={settings}
      source={source === "replay" ? "idle" : source}
      busy={busy || recordLocked}
      scanPaused={recordLocked}
      feed={nfmFeed}
      generation={p25Generation}
      applied={appliedMonitor}
      onTune={(p) => apply(presetSettings(p, settingsRef.current))}
      onMonitor={(monitor, center) => {
        const p = required(monitor.presets[0], "monitoring preset");
        const next = {
          ...presetSettings(p, settingsRef.current),
          center,
          span: SAMPLE_RATE
        };
        return active
          ? apply(next, monitor)
          : start(
              "live",
              {
                ...next,
                gain: rfDraft.auto ? null : rfDraft.gain,
                ppm: Number(rfDraft.ppm)
              },
              monitor
            );
      }}
      onStopMonitor={() => {
        const selected =
          appliedMonitor?.presets.find(
            (p) => p.id === nfmFeed.status?.selectedId
          ) ?? appliedMonitor?.presets[0];
        return apply(
          selected
            ? presetSettings(selected, settingsRef.current)
            : settingsRef.current
        );
      }}
      onHold={(id) => {
        radio.setNfmHold(id);
        audio.clear();
        setAppliedMonitor((c) => (c ? {...c, holdId: id} : null));
      }}
    />
  );
};

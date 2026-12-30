import type {FrequencyPreset} from "../presets/model";
import {type ReceiverInfo, sourceDefaults} from "../sources/model";
import type {Settings} from "../model";

import type {DecoderState} from "./useDecoderState";
import type {ReceiverState} from "./useReceiverState";

export interface DisplaySettings {
  monitoredPreset: FrequencyPreset | undefined;
  inputRate: number;
  centerLimits: Pick<ReceiverInfo, "minHz" | "maxHz">;
  displaySettings: Settings;
}

export const displaySettingsFor = (
  signals: DecoderState,
  hardware: ReceiverState
): DisplaySettings => {
  const {appliedMonitor, nfmFeed} = signals;
  const {replayView, settings, sourceOptions, source, receiver} = hardware;
  const monitoredPreset = appliedMonitor?.presets.find(
    (p) => p.id === nfmFeed.status?.selectedId
  );
  const inputRate = replayView?.sampleRate ?? settings.sampleRate;
  // A disconnected SpyServer's last shared slice is not a limit on the next
  // connection. Read and validate its current limits when connecting again.
  const centerLimits =
    sourceOptions.kind === "spyserver" && source !== "live"
      ? {minHz: 0, maxHz: sourceDefaults("spyserver").maxHz}
      : receiver;
  let displaySettings;
  if (replayView) {
    displaySettings = {
      ...replayView.settings,
      span: Math.min(settings.span, inputRate)
    };
  } else if (monitoredPreset) {
    displaySettings = {
      ...settings,
      channel: monitoredPreset.frequency,
      bandwidth: monitoredPreset.bandwidth
    };
  } else {
    displaySettings = settings;
  }

  return {monitoredPreset, inputRate, centerLimits, displaySettings};
};

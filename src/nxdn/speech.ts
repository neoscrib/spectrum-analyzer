import type {DmrCall, DmrControls} from "../dmr/model";
import {own} from "../own";
import type {SpeechReceiver} from "../transcription/types";
import {NXDN_WIDTH} from "./model";

export interface NxdnSpeechPreferences extends Omit<DmrControls, "mix"> {
  names: Record<number, string>;
  radios: Record<string, string>;
}

// Receiver preferences follow a destination across RF channels. Each call still
// has a distinct stream so consecutive talkers and simultaneous calls never mix.
export const nxdnReceiver = (call: DmrCall, ran: number): SpeechReceiver => ({
  id: `nxdn:${ran}:${call.Group ? "tg" : "unit"}:${call.Target}`,
  label: `${call.Group ? "Talkgroup" : "Individual"} ${call.Target} · RAN ${ran}`,
  modulation: "NXDN48",
  source: "live",
  frequencyHz: call.frequency,
  bandwidthHz: NXDN_WIDTH,
  ran,
  sourceRadioId: call.Source,
  ...(call.Group ? {talkgroup: call.Target} : {destinationRadioId: call.Target})
});

export const selectedNxdnReceiver = (
  receiver: SpeechReceiver,
  prefs: NxdnSpeechPreferences
): SpeechReceiver | undefined => {
  const {talkgroup, sourceRadioId, destinationRadioId} = receiver;
  const enabled =
    talkgroup === undefined
      ? prefs.privateCalls
      : (own(prefs.listen, talkgroup) ?? prefs.defaultListen);
  if (!enabled) {
    return;
  }
  const name =
    talkgroup === undefined
      ? own(prefs.radios, String(destinationRadioId))
      : own(prefs.names, talkgroup);
  const sourceRadioAlias = own(prefs.radios, String(sourceRadioId));
  return {
    ...receiver,
    ...(name && {label: `${name} · ${receiver.label}`}),
    ...(sourceRadioAlias && {sourceRadioAlias})
  };
};

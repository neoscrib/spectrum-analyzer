import {selectedNxdnReceiver, type NxdnSpeechPreferences} from "../nxdn/speech";
import {TranscriptionController} from "../transcription/controller";
import type {DmrControls} from "../dmr/model";
import {useEffect, useCallback, useRef, useState} from "react";
import type {ReceiverState} from "./useReceiverState";
import type {P25State} from "./useP25State";

export interface SpeechState {
  dmrControls: React.RefObject<DmrControls | undefined>;
  setDmrControls: (controls: DmrControls) => void;
  setNxdnSpeechPreferences: (prefs: NxdnSpeechPreferences) => void;
  speechEnabled: boolean;
  transcription: TranscriptionController;
}

export const useSpeech = (
  hardware: ReceiverState,
  p25: P25State
): SpeechState => {
  const {audio, settingsRef, radio} = hardware;
  const {p25Config} = p25;
  const dmrControls = useRef<DmrControls | undefined>(undefined);
  const setDmrControls = useCallback(
    (controls: DmrControls) => {
      dmrControls.current = controls;
      audio.setDmrControls(controls);
    },
    [audio]
  );
  const nxdnPreferences = useRef<NxdnSpeechPreferences | undefined>(undefined);
  const setNxdnSpeechPreferences = useCallback(
    (prefs: NxdnSpeechPreferences) => {
      nxdnPreferences.current = prefs;
    },
    []
  );
  const [speechEnabled, setSpeechEnabled] = useState(false);
  const [transcription] = useState(
    () =>
      new TranscriptionController({
        acceleration: () => settingsRef.current.acceleration
      })
  );
  const speechAliases = useRef(p25Config);
  speechAliases.current = p25Config;
  useEffect(() => {
    const controller = transcription;
    const session = radio;
    session.onSpeech = (packet) => {
      if (packet.receiver.id.startsWith("nxdn:")) {
        const prefs = nxdnPreferences.current;
        const receiver = prefs && selectedNxdnReceiver(packet.receiver, prefs);
        if (receiver) {
          controller.pushAudio({...packet, receiver});
        }
        return;
      }
      const tg = packet.receiver.talkgroup;
      const alias = tg
        ? speechAliases.current.rules.find(
            (r) => tg >= r.id && tg <= (r.max ?? r.id)
          )?.name
        : undefined;
      if (alias) {
        packet.receiver.label = alias;
      }
      controller.pushAudio(packet);
    };
    session.onSpeechEnd = controller.endInput;
    const unsubscribe = controller.subscribe(() => {
      const state = controller.getSnapshot();
      setSpeechEnabled(state.enabled);
      session.setSpeechEnabled(state.enabled && state.phase === "ready");
    });
    void controller.restoreHistory();
    return () => {
      unsubscribe();
      session.setSpeechEnabled(false);
      void controller.dispose();
    };
  }, [radio, transcription]);

  return {
    dmrControls,
    setDmrControls,
    setNxdnSpeechPreferences,
    speechEnabled,
    transcription
  };
};

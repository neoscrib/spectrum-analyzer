import {useEffect} from "react";
import {createFrameHandler} from "./createFrameHandler";
import type {ReceiverState} from "./useReceiverState";
import type {DecoderState} from "./useDecoderState";
import type {P25State} from "./useP25State";
import type {PlotState} from "./usePlotState";

export const useRadioEvents = (
  hardware: ReceiverState,
  signals: DecoderState,
  p25: P25State,
  plotState: PlotState
): void => {
  const {
    radio: session,
    audio: player,
    setRecording,
    setReplay,
    setSource,
    setPlaying,
    setError,
    setBusy
  } = hardware;
  const {setMeteorCapture, setAppliedMonitor} = signals;
  const {p25Timing} = p25;
  useEffect(() => {
    session.onFrame = createFrameHandler({hardware, signals, p25, plotState});
    session.onRecording = (state) => {
      setRecording(state);
      if (
        state.phase === "complete" &&
        state.mode === "library" &&
        state.info?.settings.decoder === "meteor"
      ) {
        setMeteorCapture(state.info.filename);
      }
    };
    player.onP25Timing = (issue) => {
      p25Timing.current = [issue, ...p25Timing.current.slice(0, 19)];
    };
    session.onReplay = (state) => {
      setReplay(state);
      if (state.phase === "complete") {
        player.finish();
        setSource("idle");
        setPlaying(false);
      }
    };
    session.onError = (message) => {
      player.pause();
      setPlaying(false);
      setError(message);
      void session.stop().finally(() => {
        setSource("idle");
        setAppliedMonitor(null);
        setBusy(false);
      });
    };
    return () => {
      void session.stop();
      void player.close();
    };
  }, []);
};

import {useReceiverState, type ReceiverState} from "./useReceiverState";
import {useDecoderState, type DecoderState} from "./useDecoderState";
import {useP25State, type P25State} from "./useP25State";
import {usePlotState, type PlotState} from "./usePlotState";
import {useWorkspace, type WorkspaceState} from "./useWorkspace";
import {useSpeech, type SpeechState} from "./useSpeech";
import {createTuning, type TuningActions} from "./createTuning";
import {createSearch, type SearchActions} from "./createSearch";
import {
  createSourceSelection,
  type SourceSelection
} from "./createSourceSelection";
import {createReception, type ReceptionActions} from "./createReception";
import {createReplay, type ReplayActions} from "./createReplay";
import {createRecording, type RecordingActions} from "./createRecording";
import {displaySettingsFor, type DisplaySettings} from "./displaySettingsFor";
import {useRadioEvents} from "./useRadioEvents";
import {usePreferences} from "./usePreferences";
import {useTrunkFollowing} from "./useTrunkFollowing";

export interface AnalyzerModel {
  hardware: ReceiverState;
  signals: DecoderState;
  p25: P25State;
  plotState: PlotState;
  workspace: WorkspaceState;
  speech: SpeechState;
  tuning: TuningActions;
  acquisition: SearchActions;
  sources: SourceSelection;
  reception: ReceptionActions;
  replayActions: ReplayActions;
  recordings: RecordingActions;
  display: DisplaySettings;
}

export const useAnalyzerModel = (): AnalyzerModel => {
  const hardware = useReceiverState();
  const signals = useDecoderState();
  const p25 = useP25State(hardware);
  const plotState = usePlotState(hardware);
  const workspace = useWorkspace();
  const speech = useSpeech(hardware, p25);
  const tuning = createTuning(hardware, p25, signals, plotState);
  const acquisition = createSearch(hardware, signals, plotState);
  const sources = createSourceSelection(hardware, signals);
  const reception = createReception(hardware, plotState, signals, p25);
  const replayActions = createReplay(hardware, signals, plotState, workspace);
  const recordings = createRecording(hardware, signals, tuning);
  const display = displaySettingsFor(signals, hardware);
  useRadioEvents(hardware, signals, p25, plotState);
  usePreferences(hardware, plotState, p25);
  useTrunkFollowing(p25, hardware, signals, speech, tuning);

  return {
    hardware,
    signals,
    p25,
    plotState,
    workspace,
    speech,
    tuning,
    acquisition,
    sources,
    reception,
    replayActions,
    recordings,
    display
  };
};

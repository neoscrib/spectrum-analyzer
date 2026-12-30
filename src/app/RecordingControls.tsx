import {RecordingPanel} from "../components/RecordingPanel";
import {SpectrumReplay} from "../components/SpectrumReplay";
import {useAnalyzer} from "./useAnalyzer";

export const RecordingControls: React.FC = () => {
  const {
    hardware: {
      source,
      receiver,
      settings,
      recording,
      active,
      busy,
      recordPreparing,
      radio,
      replay
    },
    signals: {appliedMonitor},
    recordings: {scheduledRecording, recordNow},
    workspace: {setLibraryId},
    replayActions: {startIqReplay},
    reception: {stop}
  } = useAnalyzer();

  return (
    <>
      <RecordingPanel
        format={source === "live" ? receiver.format : "cu8"}
        sampleRate={settings.sampleRate}
        receiver={receiver}
        state={recording}
        active={active && source !== "replay"}
        busy={busy || source === "replay"}
        preparing={recordPreparing}
        target={{
          settings,
          monitor: appliedMonitor,
          generated: source === "test" || !!receiver.generated
        }}
        onScheduled={scheduledRecording}
        onStart={recordNow}
        onLibrary={() => setLibraryId("")}
        onStop={() => radio.stopRecording()}
        onClear={() => radio.clearRecording()}
      />
      {settings.decoder === "none" && (
        <SpectrumReplay
          settings={settings}
          active={active}
          busy={busy}
          replay={replay}
          onReplay={startIqReplay}
          onStop={stop}
        />
      )}
    </>
  );
};

import {FindFrequency} from "../components/FindFrequency";
import {useAnalyzer} from "./useAnalyzer";

export const FindSignal: React.FC = () => {
  const {
    hardware: {
      settings,
      receiver,
      source,
      receiverBusy,
      searchMode,
      recordLocked,
      active,
      setFindCandidates,
      settingsRef
    },
    acquisition: {acquireFrequencySearch},
    tuning: {apply}
  } = useAnalyzer();

  return (
    <FindFrequency
      settings={settings}
      receiver={receiver}
      live={source === "live"}
      disabled={
        receiverBusy ||
        searchMode === "dmr" ||
        recordLocked ||
        (active && source !== "live")
      }
      onAcquire={acquireFrequencySearch}
      onCandidates={setFindCandidates}
      onTune={async (c) => {
        // Return to spectrum-only exploration; decoding remains a separate choice.
        const limit = (
          receiver.frequencyRanges ?? [[receiver.minHz, receiver.maxHz]]
        ).find(([lo, hi]) => c.frequency >= lo && c.frequency <= hi)!;
        const center = Math.round(
          Math.max(
            limit[0],
            Math.min(
              limit[1],
              c.frequency -
                Math.min(settings.sampleRate, receiver.nativeRate) * 0.2
            )
          )
        );
        if (
          !(await apply({
            ...settingsRef.current,
            decoder: "none",
            center,
            channel: Math.round(c.frequency),
            span: settings.sampleRate
          }))
        ) {
          throw Error(
            "Could not tune the candidate. Check the receiver connection and try again."
          );
        }
      }}
    />
  );
};

import {lazy, Suspense} from "react";
import {useAnalyzer} from "./useAnalyzer";

const MeteorPanel = lazy(() =>
  import("../components/MeteorPanel").then((m) => ({default: m.MeteorPanel}))
);
export const MeteorDecoder: React.FC = () => {
  const {
    hardware: {settings, replayView, replay, source, busy},
    display: {displaySettings},
    workspace: {openNote},
    signals: {meteorCapture, meteorStatus, meteorImages, meteorConstellation},
    replayActions: {startMeteorReplay, meteorBiasControl},
    tuning: {apply}
  } = useAnalyzer();

  return (
    <>
      {settings.decoder === "meteor" && (
        <Suspense
          fallback={<p className="caption">Loading Meteor controls…</p>}
        >
          <MeteorPanel
            settings={settings}
            passSettings={displaySettings}
            onNote={openNote}
            capture={
              replayView?.settings.decoder === "meteor"
                ? replay?.name
                : meteorCapture
            }
            status={meteorStatus}
            images={meteorImages}
            constellation={meteorConstellation}
            source={source}
            busy={busy}
            replay={replay}
            onReplay={startMeteorReplay}
            onBiasControl={meteorBiasControl}
            onApply={(meteor, frequency) =>
              apply({
                ...settings,
                meteor,
                ...(frequency === undefined
                  ? {}
                  : {channel: frequency, center: frequency - 150000})
              })
            }
          />
        </Suspense>
      )}
    </>
  );
};

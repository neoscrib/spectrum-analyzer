import {lazy, Suspense} from "react";
import {sourceDefaults} from "../sources/model";
import {useAnalyzer} from "./useAnalyzer";

const OperatorNotes = lazy(() => import("../notes/OperatorNotes"));
const Library = lazy(() => import("../library/Library"));
export const HeaderDialogs: React.FC = () => {
  const {
    hardware: {
      source,
      recordLocked,
      recordIntent,
      busy,
      receiver,
      sourceOptions,
      settings,
      error,
      active,
      replay
    },
    workspace: {
      notesOpen,
      noteTarget,
      setLibraryId,
      setNotesOpen,
      libraryId,
      openNote
    },
    display: {displaySettings},
    tuning: {apply},
    replayActions: {replayAsset}
  } = useAnalyzer();
  const tuningHint = () => {
    if (source === "replay") {
      return "Stop IQ replay before tuning.";
    }
    if (recordLocked || recordIntent.current) {
      return "Finish the recording before tuning.";
    }
    if (busy) {
      return "Tuning is paused during receiver changes and scans.";
    }
    return undefined;
  };

  return (
    <>
      {notesOpen !== null && (
        <Suspense
          fallback={
            <span role="status" className="dialog-loading loading-notes">
              Opening notes…
            </span>
          }
        >
          <OperatorNotes
            open={notesOpen}
            target={noteTarget}
            onBrowse={setLibraryId}
            onDismiss={() => setNotesOpen(false)}
            settings={displaySettings}
            receiver={
              source === "live"
                ? receiver
                : {
                    ...sourceDefaults(
                      sourceOptions.kind,
                      sourceOptions.iqFormat
                    ),
                    nativeRate: settings.sampleRate,
                    sampleRate: settings.sampleRate
                  }
            }
            blocked={tuningHint()}
            receiverError={error}
            onTune={(next) => apply(next)}
          />
        </Suspense>
      )}

      {libraryId !== undefined && (
        <Suspense
          fallback={
            <span role="status" className="dialog-loading loading-library">
              Opening library…
            </span>
          }
        >
          <Library
            focusId={libraryId}
            blocked={active || busy || recordLocked}
            playing={source === "replay" ? replay?.name : undefined}
            onClose={() => setLibraryId(undefined)}
            onReplay={replayAsset}
            onNote={notesOpen ? undefined : openNote}
          />
        </Suspense>
      )}
    </>
  );
};

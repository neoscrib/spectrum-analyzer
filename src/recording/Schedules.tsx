import {useEffect, useRef, useState} from "react";
import {CalendarClock, X, Pencil, Pause, Play, Trash2} from "lucide-react";
import {canStoreFiles, storageError} from "../library/storage";
import type {IqFormat} from "../meteor/model";
import type {RecordingKind} from "./model";
import {seek} from "./interval";
import {nextTime, useSchedules, type Target, type Schedule} from "./schedules";
import "./recording.css";
import {when} from "./schedule-display";
import {ScheduleEditor} from "./ScheduleEditor";
import {
  ConfirmationDialog,
  type ConfirmationRequest
} from "../components/ConfirmationDialog";

export interface Options {
  target: Target;
  kind: RecordingKind;
  opus: boolean;
  folder?: string | undefined;
  seconds: number;
  format: IqFormat;
}

interface ISchedulesProps extends Options {
  busy: boolean;
  active: boolean;
  onRun: (s: Schedule) => Promise<string>;
}

export const Schedules: React.FC<ISchedulesProps> = ({
  active,
  busy,
  onRun,
  ...options
}) => {
  let source: "test" | "live" | null;
  if (active) {
    if (options.target.generated) {
      source = "test";
    } else {
      source = "live";
    }
  } else {
    source = null;
  }
  const {list, save, error} = useSchedules(source, onRun);
  const [message, setMessage] = useState("");
  const [confirmation, setConfirmation] = useState<ConfirmationRequest>();
  const [editor, setEditor] = useState<Schedule | "new" | null>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const [now, setNow] = useState(Date.now);
  const running = (s: Schedule) =>
    s.last?.running && now < s.last.at + (s.interval.seconds + 10) * 1000;
  const next = list.find((s) => isFinite(nextTime(s)));
  const summary = (s: Schedule) =>
    s.last?.running && !running(s) ? "Interrupted" : s.last?.status;
  useEffect(() => {
    if (!list.length) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [list.length]);
  const open = (plan: Schedule | "new") => {
    setMessage("");
    setEditor(plan);
    modal.current?.showModal();
  };
  async function manage(s: Schedule, remove = false) {
    try {
      setMessage("");
      await save(
        {
          ...s,
          paused: !s.paused,
          cursor: s.paused
            ? seek(s.interval, s.cursor, Date.now() + 1)
            : s.cursor
        },
        remove
      );
    } catch (e) {
      setMessage(storageError(e));
    }
  }
  const close = () => modal.current?.close();

  return (
    <div className="schedule-section">
      <button
        className="button"
        disabled={busy || !canStoreFiles() || typeof indexedDB === "undefined"}
        onClick={() => open("new")}
      >
        <CalendarClock size={15} /> Schedule recording
      </button>
      {!canStoreFiles() && <p>Scheduling requires local library storage.</p>}
      {list.map((s) => {
        const scheduleStatus = () => {
          if (s.paused) {
            return "Paused";
          }
          if (running(s)) {
            return "Recording…";
          }
          if (isFinite(nextTime(s))) {
            return "Next · " + when(nextTime(s));
          }
          return "Finished";
        };
        const targetLabel = () => {
          if (options.target.generated === s.generated && active) {
            return "Receiver ready";
          }
          if (s.generated) {
            return "Start a test signal";
          }
          return "Connect a live receiver";
        };
        return (
          <article key={s.id}>
            <div>
              <strong>{s.name}</strong> · {s.kind.toUpperCase()}
              <br />
              {scheduleStatus()}
            </div>
            <div className="schedule-actions">
              <button
                aria-label={"Edit " + s.name}
                title="Edit schedule"
                disabled={!!running(s)}
                onClick={() => open(s)}
              >
                <Pencil size={14} />
              </button>
              <button
                aria-label={(s.paused ? "Resume " : "Pause ") + s.name}
                title={s.paused ? "Resume" : "Pause"}
                disabled={!!running(s) || (!s.paused && !isFinite(nextTime(s)))}
                onClick={() => void manage(s)}
              >
                {s.paused ? <Play size={14} /> : <Pause size={14} />}
              </button>
              <button
                aria-label={"Delete " + s.name}
                title="Delete schedule"
                disabled={!!running(s)}
                onClick={() =>
                  setConfirmation({
                    title: "Delete schedule?",
                    message: `“${s.name}” will no longer run. Saved recordings will be kept.`,
                    action: "Delete schedule",
                    onConfirm: () => void manage(s, true)
                  })
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
            {s === next && <small>{targetLabel()}</small>}
            {s.last && (
              <small>
                Last · {when(s.last.at)} · {summary(s)}
              </small>
            )}
          </article>
        );
      })}
      {(message || error) && (
        <p role="alert" className="iq-error">
          {message || error}
        </p>
      )}
      <ConfirmationDialog
        request={confirmation}
        onDismiss={() => setConfirmation(undefined)}
      />
      <dialog
        className="schedule-dialog"
        aria-labelledby="schedule-title"
        ref={modal}
        onClose={() => setEditor(null)}
      >
        <div className="schedule-head">
          <h2 id="schedule-title">
            {editor === "new" ? "Schedule recording" : "Edit schedule"}
          </h2>
          <button aria-label="Close schedule" onClick={close}>
            <X size={19} />
          </button>
        </div>
        <p>
          Keep Spectrum open, the device awake and the{" "}
          {(editor && editor !== "new" ? editor : options.target).generated
            ? "test signal"
            : "receiver"}{" "}
          running. Browser suspension can cause missed runs. Overlaps are
          skipped. Files save to this device’s library.
        </p>
        {editor && (
          <ScheduleEditor
            {...options}
            plan={editor === "new" ? undefined : editor}
            save={(s) => save(s)}
            close={close}
          />
        )}
      </dialog>
    </div>
  );
};

import {useEffect, useRef, useState} from "react";
import {CalendarClock, X, Pencil, Pause, Play, Trash2} from "lucide-react";
import {tuningText} from "../notes/tuning";
import {fileSize} from "../library/links";
import {canStoreFiles, storageError} from "../library/storage";
import type {IqFormat} from "../meteor/model";
import type {RecordingKind} from "./model";
import {FormatField, NoteField} from "./Options";
import {byteRate, noteFolder} from "./destination";
import {
  type Interval,
  type Unit,
  parseInterval,
  formatInterval,
  occurrence,
  seek,
  localStamp,
  weekday,
  zoneOf
} from "./interval";
import {
  hasAudio,
  nextTime,
  useSchedules,
  type Target,
  type Schedule
} from "./schedules";
import "./recording.css";

const when = (ms: number) =>
  new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short"
  });
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function tuning(t: Target) {
  return [
    t.generated ? "Test" : "Live",
    tuningText(t.settings),
    "Center " + t.settings.center / 1e6 + " MHz",
    t.settings.sampleRate / 1e6 + " MSPS",
    t.monitor ? "Bank window" : ""
  ]
    .filter(Boolean)
    .join(" · ");
}
interface Options {
  target: Target;
  kind: RecordingKind;
  opus: boolean;
  folder?: string;
  seconds: number;
  format: IqFormat;
}
type EditorProps = Options & {
  plan?: Schedule;
  save: (plan: Schedule) => Promise<void>;
  close: () => void;
};
function Editor({
  target,
  kind: initial,
  opus,
  folder: initialFolder,
  seconds,
  format,
  plan,
  save,
  close
}: EditorProps) {
  const [snapshot, setSnapshot] = useState<Target>(() => plan ?? target);
  const [name, setName] = useState(plan?.name ?? tuningText(target.settings));
  const [kind, setKind] = useState(plan?.kind ?? initial);
  const [folder, setFolder] = useState(plan ? plan.folder : initialFolder);
  const [fields, setFields] = useState<Interval>(
    () =>
      plan?.interval ?? {
        start: localStamp(
          new Date(Math.ceil((Date.now() + 60000) / 60000) * 60000)
        ),
        seconds: seconds || 60,
        every: 1
      }
  );
  const [minute, setMinute] = useState(
    fields.unit === "S" && fields.every % 60 === 0
  );
  const durationUnit = () => {
    if (fields.seconds % 3600 === 0) {
      return 3600;
    }
    if (fields.seconds % 60 === 0) {
      return 60;
    }
    return 1;
  };
  const [scale, setScale] = useState(durationUnit());
  const [spec, setSpec] = useState<string>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const advanced = spec !== undefined;
  const offset = zoneOf(fields.start);
  const update = (patch: Partial<Interval>) => {
    setFields({...fields, ...patch});
    setError("");
  };
  const changeMode = (iso: boolean) => {
    if (iso === advanced) {
      return;
    }
    try {
      if (iso) {
        setSpec(formatInterval(fields));
      } else {
        const i = parseInterval(spec!);
        setFields(i);
        setMinute(i.unit === "S" && i.every % 60 === 0);
        const durationUnit = () => {
          if (i.seconds % 3600 === 0) {
            return 3600;
          }
          if (i.seconds % 60 === 0) {
            return 60;
          }
          return 1;
        };
        setScale(durationUnit());
        setSpec(undefined);
      }
      setError("");
    } catch (e) {
      setError(storageError(e));
    }
  };
  function checked() {
    const i = parseInterval(spec ?? formatInterval(fields));
    if (kind === "iq" && i.seconds > 3600) {
      throw Error("IQ captures are limited to one hour.");
    }
    if (kind === "opus" && !opus) {
      throw Error("Opus encoding is unavailable here. Choose WAV.");
    }
    if (kind !== "iq" && !hasAudio(snapshot)) {
      throw Error("Choose a decoder with audio or record raw IQ.");
    }
    if (folder !== undefined) {
      noteFolder(folder);
    }
    const cursor = seek(i, 0, Date.now() + 1);
    if (!isFinite(occurrence(i, cursor))) {
      throw Error("Choose a start or recurrence with a future recording.");
    }
    return {i, cursor};
  }
  let issue = "";
  let size = "";
  let preview: number[] = [];
  try {
    const {i, cursor} = checked();
    preview = [0, 1, 2].map((n) => occurrence(i, cursor + n)).filter(isFinite);
    size = fileSize(
      byteRate(kind, snapshot.settings.sampleRate, format) * i.seconds
    );
  } catch (e) {
    issue = storageError(e);
  }
  async function submit() {
    setPending(true);
    try {
      const {i, cursor} = checked();
      if (!name.trim()) {
        throw Error("Enter a schedule name.");
      }
      await save({
        settings: snapshot.settings,
        monitor: snapshot.monitor,
        generated: snapshot.generated,
        id: plan?.id ?? crypto.randomUUID(),
        version: plan?.version ?? 0,
        name: name.trim(),
        kind,
        folder: folder === undefined ? undefined : noteFolder(folder),
        interval: i,
        cursor,
        paused: plan?.paused ?? false,
        last: plan?.last
      });
      close();
    } catch (e) {
      setError(storageError(e));
    } finally {
      setPending(false);
    }
  }
  const startDay = (() => {
    try {
      return weekday(fields.start);
    } catch {
      return 0;
    }
  })();
  return (
    <form
      className="schedule-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="schedule-pair">
        <label className="record-field">
          Schedule name
          <input
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <FormatField
          value={kind}
          change={setKind}
          audio={hasAudio(snapshot)}
          opus={opus}
        />
      </div>
      <div className="schedule-tuning">
        <strong>Saved tuning</strong>
        <div>{tuning(snapshot)}</div>
        <small>
          Tunes for this recording, then restores your previous settings.
        </small>
        {plan && (
          <button
            className="button"
            type="button"
            onClick={() => {
              setSnapshot(target);
              if (!hasAudio(target)) {
                setKind("iq");
              }
            }}
          >
            Use current tuning
          </button>
        )}
      </div>
      <div className="schedule-modes">
        <button
          type="button"
          aria-pressed={!advanced}
          onClick={() => changeMode(false)}
        >
          Calendar
        </button>
        <button
          type="button"
          aria-pressed={advanced}
          onClick={() => changeMode(true)}
        >
          ISO 8601
        </button>
      </div>
      {advanced ? (
        <div>
          <label className="record-field">
            ISO 8601 interval
            <input
              required
              spellCheck={false}
              className="schedule-spec"
              value={spec}
              onChange={(e) => {
                setSpec(e.target.value);
                setError("");
              }}
            />
          </label>
          <p>
            Example <code>R4/2027-01-06T11:00:00/PT15M/F1W</code> records 15
            minutes weekly, four times. Use R/ to repeat indefinitely. Omit R
            and F for one recording.
          </p>
          <p>
            Use F with S, H, D, W, M or Y. F300S is every five minutes. Times
            use {zone} unless you include Z or a UTC offset.
          </p>
        </div>
      ) : (
        <>
          <div className="schedule-pair">
            <label className="record-field">
              Starts · {offset || zone}
              <input
                type="datetime-local"
                aria-label="Start time"
                required
                step="1"
                value={fields.start.replace(/(Z|[+-]\d\d:\d\d)$/, "")}
                onChange={(e) =>
                  update({start: e.target.value + offset, days: undefined})
                }
              />
            </label>
            <div className="record-field">
              Duration
              <div className="schedule-line">
                <input
                  aria-label="Duration amount"
                  type="number"
                  min={1}
                  required
                  value={fields.seconds / scale || ""}
                  onChange={(e) =>
                    update({seconds: Number(e.target.value) * scale})
                  }
                />
                <select
                  aria-label="Duration unit"
                  value={scale}
                  onChange={(e) => {
                    const s = Number(e.target.value);
                    update({seconds: (fields.seconds / scale) * s});
                    setScale(s);
                  }}
                >
                  <option value="1">Seconds</option>
                  <option value="60">Minutes</option>
                  <option value="3600">Hours</option>
                </select>
              </div>
            </div>
          </div>
          <div className="schedule-pair">
            <div className="record-field">
              Repeat
              <div className="schedule-line">
                {fields.unit && (
                  <>
                    <span>Every</span>
                    <input
                      type="number"
                      required
                      min={1}
                      aria-label="Repeat every"
                      value={fields.every / (minute ? 60 : 1) || ""}
                      onChange={(e) =>
                        update({
                          every: Number(e.target.value) * (minute ? 60 : 1)
                        })
                      }
                    />
                  </>
                )}
                <select
                  aria-label="Repeat"
                  value={minute ? "min" : (fields.unit ?? "")}
                  onChange={(e) => {
                    const v = e.target.value;
                    setMinute(v === "min");
                    update({
                      unit: v === "min" ? "S" : (v as Unit) || undefined,
                      days: undefined,
                      every: v === "min" ? 60 : 1,
                      count: v ? fields.count : undefined
                    });
                  }}
                >
                  <option value="">Does not repeat</option>
                  {Object.entries({
                    S: "Seconds",
                    min: "Minutes",
                    H: "Hours",
                    D: "Days",
                    W: "Weeks",
                    M: "Months",
                    Y: "Years"
                  }).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {fields.unit && (
              <div className="record-field">
                Ends
                <div className="schedule-line">
                  <select
                    aria-label="Ends"
                    value={fields.count === undefined ? "never" : "after"}
                    onChange={(e) =>
                      update({
                        count: e.target.value === "never" ? undefined : 4
                      })
                    }
                  >
                    <option value="never">Never</option>
                    <option value="after">After</option>
                  </select>
                  {fields.count !== undefined && (
                    <>
                      <input
                        type="number"
                        required
                        min={1}
                        aria-label="Occurrences"
                        value={fields.count || ""}
                        onChange={(e) =>
                          update({count: Number(e.target.value)})
                        }
                      />
                      <span>runs</span>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
          {fields.unit === "W" && (
            <div className="schedule-days">
              {dayNames.map((day, n) => {
                const days = fields.days ?? [startDay];
                const on = days.includes(n + 1);
                return (
                  <button
                    type="button"
                    key={day}
                    disabled={startDay === n + 1}
                    aria-pressed={on}
                    onClick={() => {
                      const selected = on
                        ? days.filter((d) => d !== n + 1)
                        : [...days, n + 1].sort((a, b) => a - b);
                      update({
                        days: selected.length > 1 ? selected : undefined
                      });
                    }}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
      {preview.length > 0 && (
        <div className="schedule-preview">
          <strong>
            {preview.length === 1 ? "Next recording" : "Next recordings"} · ~
            {size} each
          </strong>
          {preview.map((time) => (
            <time key={time}>{when(time)}</time>
          ))}
        </div>
      )}
      <NoteField folder={folder} change={setFolder} />
      {(error || issue) && (
        <p role="alert" className="iq-error">
          {error || issue}
        </p>
      )}
      <div className="schedule-foot">
        <button type="button" className="button" onClick={close}>
          Cancel
        </button>
        <button className="button primary" disabled={pending || !!issue}>
          Save schedule
        </button>
      </div>
    </form>
  );
}

export function Schedules({
  active,
  busy,
  onRun,
  ...options
}: Options & {
  busy: boolean;
  active: boolean;
  onRun: (s: Schedule) => Promise<string>;
}) {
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
  function open(plan: Schedule | "new") {
    setMessage("");
    setEditor(plan);
    modal.current?.showModal();
  }
  async function manage(s: Schedule, remove = false) {
    try {
      setMessage("");
      if (
        remove &&
        !window.confirm("Delete this schedule? Saved recordings will be kept.")
      ) {
        return;
      }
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
                onClick={() => void manage(s, true)}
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
          <Editor
            {...options}
            plan={editor === "new" ? undefined : editor}
            save={(s) => save(s)}
            close={close}
          />
        )}
      </dialog>
    </div>
  );
}

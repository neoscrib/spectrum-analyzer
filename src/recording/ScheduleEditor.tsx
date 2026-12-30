import {FormatField} from "./FormatField";
import {NoteField} from "./NoteField";
import {hasAudio, type Schedule} from "./schedules";
import {when, zone, tuning} from "./schedule-display";
import type {Options} from "./Schedules";
import {RecurrenceFields} from "./RecurrenceFields";
import {useScheduleEditor} from "./useScheduleEditor";

interface IScheduleEditorProps extends Options {
  plan?: Schedule | undefined;
  save: (plan: Schedule) => Promise<void>;
  close: () => void;
}

export const ScheduleEditor: React.FC<IScheduleEditorProps> = ({
  target,
  kind: initial,
  opus,
  folder: initialFolder,
  seconds,
  format,
  plan,
  save,
  close
}) => {
  const {
    submit,
    name,
    setName,
    kind,
    setKind,
    snapshot,
    setSnapshot,
    advanced,
    changeMode,
    spec,
    setSpec,
    setError,
    fields,
    offset,
    update,
    scale,
    setScale,
    minute,
    setMinute,
    preview,
    size,
    folder,
    setFolder,
    error,
    issue,
    pending
  } = useScheduleEditor({
    plan,
    target,
    initial,
    initialFolder,
    seconds,
    opus,
    format,
    save,
    close
  });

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
        <RecurrenceFields
          fields={fields}
          offset={offset}
          update={update}
          scale={scale}
          setScale={setScale}
          minute={minute}
          setMinute={setMinute}
        />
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
};

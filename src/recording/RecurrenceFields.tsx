import {type Interval, type Unit, weekday} from "./interval";
import {zone} from "./schedule-display";

export const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
interface IRecurrenceFieldsProps {
  fields: Interval;
  offset: string;
  update: (patch: Partial<Interval>) => void;
  scale: number;
  setScale: React.Dispatch<React.SetStateAction<number>>;
  minute: boolean;
  setMinute: React.Dispatch<React.SetStateAction<boolean>>;
}

export const RecurrenceFields: React.FC<IRecurrenceFieldsProps> = ({
  fields,
  offset,
  update,
  scale,
  setScale,
  minute,
  setMinute
}) => {
  const startDay = (() => {
    try {
      return weekday(fields.start);
    } catch {
      return 0;
    }
  })();

  return (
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
                    onChange={(e) => update({count: Number(e.target.value)})}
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
  );
};

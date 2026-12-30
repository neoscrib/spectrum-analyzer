import {own} from "../own";
import {displayValue} from "./display-value";
import {useMemo, useState} from "react";
import type {Rtl433Message as Message} from "../rtl433/model";
import {byteMask, groupRows, packetFields} from "../rtl433/packet";

type Selection = {field: string} | {row: number; byte: number};
const same = (a: Selection | null, b: Selection) =>
  JSON.stringify(a) === JSON.stringify(b);

function PacketInspector({message: {data, raw}}: {message: Message}) {
  const fields = useMemo(() => packetFields(data, raw), [data, raw]);
  const groups = useMemo(() => (raw ? groupRows(raw) : []), [raw]);
  const [hover, setHover] = useState<Selection | null>(null);
  const [focus, setFocus] = useState<Selection | null>(null);
  const [pinned, setPinned] = useState<Selection | null>(null);
  const [bits, setBits] = useState(false);
  const selection = hover ?? focus ?? pinned;
  const activeFields = Object.entries(fields).filter(([key, field]) => {
    if (!selection) {
      return false;
    }
    if ("field" in selection) {
      return key === selection.field;
    }
    const group = groups.find((group) => group.row.index === selection.row);
    return group?.indexes.some((index) =>
      byteMask(field, index, selection.byte)
    );
  });
  function handlers(target: Selection) {
    return {
      onMouseEnter: () => setHover(target),
      onMouseLeave: () => setHover(null),
      onFocus: () => setFocus(target),
      onBlur: () => setFocus(null),
      onClick: () => setPinned((old) => (same(old, target) ? null : target)),
      "aria-pressed": same(pinned, target)
    };
  }
  const fieldLabel = () => {
    if (activeFields.length) {
      return activeFields
        .map(([key, field]) => `${key}: ${field.description}`)
        .join(" · ");
    }
    if (Object.keys(fields).length) {
      return "Hover or focus a marked field or byte to link the views. Click to pin; Escape clears selection.";
    }
    return "No verified field mapping for this message. Raw data is still available.";
  };
  return (
    <div
      className="rtl433-inspector"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setPinned(null);
          setHover(null);
          setFocus(null);
        }
      }}
    >
      <section className="rtl433-decoded" aria-label="Decoded message fields">
        <h3>Decoded message</h3>
        <pre>
          {"{\n"}
          {Object.entries(data).map(([key, value], i, entries) => {
            const text = `  ${JSON.stringify(key)}: ${JSON.stringify(value, null, 2)}${i + 1 < entries.length ? "," : ""}`;
            const highlighted = activeFields.some(([field]) => field === key);
            return (
              <span key={key}>
                {own(fields, key) ? (
                  <button
                    type="button"
                    className={`rtl433-field${highlighted ? " is-highlighted" : ""}`}
                    data-field={key}
                    data-highlighted={highlighted}
                    title={own(fields, key)?.description}
                    {...handlers({field: key})}
                  >
                    {text}
                  </button>
                ) : (
                  <span
                    className="rtl433-unmapped"
                    title="Metadata or no verified packet mapping"
                  >
                    {text}
                  </span>
                )}
                {"\n"}
              </span>
            );
          })}
          {"}"}
        </pre>
      </section>
      <section className="rtl433-raw" aria-label="Raw demodulated data">
        <div className="rtl433-raw-heading">
          <h3>Raw hex</h3>
          {!!raw?.rows.length && (
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={bits}
                onChange={(e) => setBits(e.target.checked)}
              />{" "}
              Show bits
            </label>
          )}
          {pinned && (
            <button
              type="button"
              className="rtl433-clear-selection"
              onClick={() => {
                setPinned(null);
                setHover(null);
                setFocus(null);
              }}
            >
              Clear selection
            </button>
          )}
        </div>
        {raw ? (
          <>
            <p className="caption">
              Demodulated source rows · MSB first. Rows may include repeats or
              other packets. Brackets mark partial bytes.
            </p>
            {groups.map(({row, indexes}) => (
              <div className="rtl433-raw-row" key={row.index}>
                <div className="rtl433-raw-row-heading">
                  Row {row.index + 1} · {row.bits} bits
                  {indexes.length > 1
                    ? ` · ${indexes.length} identical rows`
                    : ""}
                  {row.sourceBits > row.bits
                    ? ` / ${row.sourceBits} source bits`
                    : ""}
                </div>
                <div className={`rtl433-hex-grid${bits ? " with-bits" : ""}`}>
                  {Array.from({length: row.hex.length / 2}, (_, byte) => {
                    const hex = row.hex.slice(byte * 2, byte * 2 + 2);
                    const valid = Math.min(8, row.bits - byte * 8);
                    const displayed =
                      valid === 8 ? hex : hex.slice(0, Math.ceil(valid / 4));
                    const mask = activeFields.reduce(
                      (mask, [, field]) =>
                        mask |
                        indexes.reduce(
                          (m, index) => m | byteMask(field, index, byte),
                          0
                        ),
                      0
                    );
                    const mapped = Object.entries(fields)
                      .filter(([, field]) =>
                        indexes.some((index) => byteMask(field, index, byte))
                      )
                      .map(([key]) => key);
                    const title = `Row ${row.index + 1}, byte ${byte + 1} (offset ${byte}): ${hex} · ${valid} captured bits${mapped.length ? ` · ${mapped.join(", ")}` : ""}${mask ? ` · selected mask 0x${mask.toString(16).padStart(2, "0").toUpperCase()}` : ""}${valid < 8 ? " · remaining bits are padding, not captured" : ""}`;
                    return (
                      <button
                        type="button"
                        key={byte}
                        className={`rtl433-byte${mask ? " is-highlighted" : ""}`}
                        data-row={row.index}
                        data-byte={byte}
                        data-mask={mask}
                        title={title}
                        aria-label={title}
                        {...handlers({row: row.index, byte})}
                      >
                        <span className="rtl433-hex-value">
                          {valid < 8 && "["}
                          {Array.from(displayed, (digit, nibble) => (
                            <span
                              key={nibble}
                              className={
                                mask & (nibble ? 15 : 240)
                                  ? "is-highlighted"
                                  : ""
                              }
                            >
                              {digit}
                            </span>
                          ))}
                          {valid < 8 && "]"}
                        </span>
                        {bits && (
                          <span className="rtl433-byte-bits">
                            {Array.from({length: 8}, (_, bit) => (
                              <span
                                key={bit}
                                className={`${bit >= valid ? "is-padding" : ""}${mask & (1 << (7 - bit)) ? " is-highlighted" : ""}`}
                              >
                                {bit < valid
                                  ? (parseInt(hex, 16) >> (7 - bit)) & 1
                                  : "·"}
                              </span>
                            ))}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {!row.bits && <span className="caption">Empty row</span>}
                </div>
              </div>
            ))}
            {raw.truncated && (
              <p className="rtl433-raw-warning">
                Raw capture is truncated; only retained bits are shown.
              </p>
            )}
            <p className="rtl433-field-help" data-testid="rtl433-field-help">
              {fieldLabel()}
            </p>
          </>
        ) : (
          <p className="caption">
            No raw capture is available for this message.
          </p>
        )}
      </section>
    </div>
  );
}

export function Rtl433Message({
  message: m,
  defaultOpen
}: {
  message: Message;
  defaultOpen: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultOpen);
  return (
    <details
      className="rtl433-message"
      open={defaultOpen}
      data-message-id={m.id}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary>
        <strong>{displayValue(m.data.model ?? "Unknown device")}</strong>
        <span>
          {m.data.id !== undefined
            ? `ID ${displayValue(m.data.id)}`
            : `Protocol ${displayValue(m.data.protocol ?? "?")}`}
        </span>
        <span>
          {(m.frequency / 1e6).toFixed(4)} MHz ·{" "}
          {m.source === "test" ? "GENERATED TEST" : "LIVE"} ·{" "}
          {displayValue(m.data.time ?? "—")}
        </span>
      </summary>
      {expanded && <PacketInspector message={m} />}
    </details>
  );
}

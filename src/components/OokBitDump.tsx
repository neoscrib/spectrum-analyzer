import {Fragment, type KeyboardEvent} from "react";
import type {formatOokDump, OokInterpretation} from "../ook/model";

import {type Inspection, micros, overlaps} from "./ook-inspection";
import {useDumpSelection} from "./useDumpSelection";

const navigate = (event: KeyboardEvent<HTMLSpanElement>, selector: string) => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
    return;
  }
  event.preventDefault();
  const nodes = Array.from(
    event.currentTarget.closest("pre")!.querySelectorAll<HTMLElement>(selector)
  );
  const current = nodes.indexOf(event.currentTarget);
  let next;
  if (event.key === "Home") {
    next = 0;
  } else if (event.key === "End") {
    next = nodes.length - 1;
  } else {
    next = Math.max(
      0,
      Math.min(
        nodes.length - 1,
        current + (event.key === "ArrowRight" ? 1 : -1)
      )
    );
  }
  nodes.at(next)?.focus();
};

interface IOokBitDumpProps {
  dump: ReturnType<typeof formatOokDump>;
  data: OokInterpretation;
  hover: Inspection | null;
  onInspect: (selection: Inspection | null) => void;
}

export const OokBitDump: React.FC<IOokBitDumpProps> = ({
  dump,
  data,
  hover,
  onInspect
}) => {
  const {copy, copied, binary, hex, copyError} = useDumpSelection({
    hover,
    dump
  });
  if (!dump) {
    return (
      <p className="caption" data-testid="ook-bits">
        Select PWM, PPM, or NRZ to interpret timings and show binary and hex
        dumps.
      </p>
    );
  }

  return (
    <>
      <div
        className="ook-dumps"
        role="group"
        aria-label="Interpreted OOK binary and hex dumps"
      >
        {(
          [
            ["binary", "Binary", dump.binary],
            ["hex", "Hex · MSB first", dump.hex]
          ] as const
        ).map(([kind, label, value]) => {
          const dumpSuffix = () => {
            if (!dump.groups.length) {
              return "—";
            }
            if (dump.truncated) {
              return "\n…";
            }
            return null;
          };
          return (
            <div className="ook-dump" key={kind}>
              <div className="ook-dump-heading">
                <span>{label}</span>
                <button
                  className="small"
                  type="button"
                  disabled={!value}
                  aria-label={`Copy ${kind} dump`}
                  onClick={() => void copy(kind, value)}
                >
                  {copied === kind ? "Copied" : "Copy"}
                </button>
              </div>
              <pre
                ref={kind === "binary" ? binary : hex}
                data-testid={kind === "binary" ? "ook-bits" : "ook-hex"}
              >
                {dump.groups.map((group, groupIndex) => {
                  const byteSeparator = () => {
                    if (groupIndex) {
                      if (groupIndex % 4 === 0) {
                        return "\n";
                      }
                      return " ";
                    }
                    return null;
                  };
                  return (
                    <Fragment key={group.startBit}>
                      {byteSeparator()}
                      {kind === "binary" ? (
                        group.binary.split("").map((bit, i) => {
                          const index = group.startBit + i;
                          const span = data.spans.at(index);
                          const inspect = () =>
                            onInspect({firstBit: index, endBit: index + 1});
                          return (
                            <span
                              key={index}
                              className={`ook-bit ${overlaps(hover, index, index + 1) ? "is-highlighted" : ""}`}
                              role="button"
                              tabIndex={index === 0 ? 0 : -1}
                              data-bit-index={index}
                              data-highlighted={overlaps(
                                hover,
                                index,
                                index + 1
                              )}
                              aria-label={`Bit ${index + 1} = ${bit}`}
                              title={
                                span
                                  ? `Bit ${index + 1} = ${bit} · ${micros(span.startUs)}–${micros(span.endUs)} µs`
                                  : undefined
                              }
                              onPointerEnter={inspect}
                              onPointerLeave={() => onInspect(null)}
                              onFocus={inspect}
                              onBlur={() => onInspect(null)}
                              onClick={inspect}
                              onKeyDown={(event) => navigate(event, ".ook-bit")}
                            >
                              {bit}
                            </span>
                          );
                        })
                      ) : (
                        <span
                          className={`ook-hex-group ${overlaps(hover, group.startBit, group.endBit) ? "is-highlighted" : ""}`}
                          role="button"
                          tabIndex={groupIndex === 0 ? 0 : -1}
                          data-byte-index={groupIndex}
                          data-highlighted={overlaps(
                            hover,
                            group.startBit,
                            group.endBit
                          )}
                          aria-label={`Hex ${group.hex}, bits ${group.startBit + 1}–${group.endBit}`}
                          onPointerEnter={() =>
                            onInspect({
                              firstBit: group.startBit,
                              endBit: group.endBit
                            })
                          }
                          onPointerLeave={() => onInspect(null)}
                          onFocus={() =>
                            onInspect({
                              firstBit: group.startBit,
                              endBit: group.endBit
                            })
                          }
                          onBlur={() => onInspect(null)}
                          onClick={() =>
                            onInspect({
                              firstBit: group.startBit,
                              endBit: group.endBit
                            })
                          }
                          onKeyDown={(event) =>
                            navigate(event, ".ook-hex-group")
                          }
                        >
                          {group.hex}
                        </span>
                      )}
                    </Fragment>
                  );
                })}
                {dumpSuffix()}
              </pre>
            </div>
          );
        })}
      </div>
      <p className="caption" data-testid="ook-dump-note">
        {dump.truncated ? "At least " : ""}
        {dump.bitCount} interpreted bits
        {dump.unknownBits
          ? ` · ${dump.unknownBits} uncertain ${dump.unknownBits === 1 ? "bit" : "bits"}`
          : ""}
        {dump.partialByteBits
          ? ` · final byte has ${dump.partialByteBits} of 8 bits`
          : ""}
        .
        {dump.trailingBits
          ? ` [${dump.trailingBits}] shows trailing bits that do not fill a hex digit; no zero padding is added.`
          : ""}
        {dump.unknownBits
          ? " ? marks a timing mismatch in binary and an unknown nibble in hex."
          : ""}
        {dump.truncated
          ? " The interpretation limit was reached; this is a partial dump."
          : ""}
      </p>
      {copyError && (
        <p className="caption" role="alert">
          {copyError}
        </p>
      )}
    </>
  );
};

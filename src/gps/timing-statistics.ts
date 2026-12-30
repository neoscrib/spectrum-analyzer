import type {Row, ClockEvidence} from "./diagnostic-types";

export interface Distribution {
  count: number;
  p50: number | undefined;
  p95: number | undefined;
  p99: number | undefined;
  max: number | undefined;
}

export const distribution = (
  rows: Row[],
  value: (row: Row) => number | undefined
): Distribution => {
  const sorted = rows
    .map(value)
    .filter((v): v is number => v !== undefined)
    .sort((a, b) => a - b);
  const at = (fraction: number) =>
    sorted[Math.ceil(sorted.length * fraction) - 1];
  return {
    count: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: at(1)
  };
};

// Require agreement on multiple independent PRNs. This is evidence only,
// never an instruction to patch samples or alter the navigation clock.
export const consensus = (pairs: ClockEvidence[]): number | undefined => {
  const values = pairs.map((p) => p.excessMs).sort((a, b) => a - b);
  const median = values[Math.floor(values.length / 2)];
  if (median === undefined) {
    return;
  }
  const group = values.filter((x) => Math.abs(x - median) < 0.5);
  if (group.length >= 2 && group.length > values.length / 2) {
    return group.reduce((a, b) => a + b, 0) / group.length;
  }
};

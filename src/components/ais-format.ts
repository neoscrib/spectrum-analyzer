export const formatAisNumber = (
  value: number | null | undefined,
  digits = 1
): string =>
  value == null
    ? "—"
    : value.toLocaleString(undefined, {maximumFractionDigits: digits});

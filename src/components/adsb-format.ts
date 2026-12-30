export const methods = {
  global: "Global even/odd CPR",
  "local-aircraft": "Local CPR · recent aircraft position",
  "local-receiver": "Local CPR · receiver reference",
  "surface-pair": "Surface CPR pair · nearby reference"
};

export const formatAdsbNumber = (n: number | undefined, digits = 0): string =>
  n === undefined
    ? "—"
    : n.toLocaleString(undefined, {maximumFractionDigits: digits});

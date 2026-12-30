/** Fail at the lookup when a fixture or internal invariant requires a value. */
export const required = <T>(value: T | undefined, label = "value"): T => {
  if (value === undefined) {
    throw new Error(`Missing required ${label}.`);
  }
  return value;
};

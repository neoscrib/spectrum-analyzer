/** Distinguish JSON objects from arrays and scalar values before reading fields. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const parseRecord = (text: string): Record<string, unknown> => {
  const data: unknown = JSON.parse(text);
  if (!isRecord(data)) {
    throw new TypeError("Expected a JSON object.");
  }
  return data;
};

// Array.isArray alone discards the unknown element type.
export const isList = (value: unknown): value is unknown[] =>
  Array.isArray(value);

export const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** Keep structured decoder fields readable in compact labels. */
export const displayValue = (value: unknown): string => {
  return typeof value === "string" ? value : (JSON.stringify(value) ?? "—");
};

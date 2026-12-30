/** Read a dictionary entry without falling through to Object.prototype.
 * Useful for names from imported files and optional decoder fields. */
export const own = <T extends object, K extends keyof T>(
  record: T,
  key: K
): T[K] | undefined => {
  return Object.hasOwn(record, key) ? Reflect.get(record, key) : undefined;
};

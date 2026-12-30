/** A generated bridge must not be promoted to live RF just because it uses the
 * receiver read path. Retain the built-in fixture's more specific label. */
export const generatedReceiver = (metadata: unknown): string | undefined => {
  if (!metadata || typeof metadata !== "object" || !("receiver" in metadata)) {
    return;
  }
  const receiver = metadata.receiver;
  if (
    !receiver ||
    typeof receiver !== "object" ||
    !("generated" in receiver) ||
    receiver.generated !== true
  ) {
    return;
  }
  return "name" in receiver && typeof receiver.name === "string"
    ? receiver.name.slice(0, 160)
    : "generated receiver";
};

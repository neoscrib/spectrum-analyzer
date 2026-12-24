export function encryptionLabel(encrypted: boolean | null): string {
  return encrypted === true
    ? "Encrypted"
    : encrypted === false
      ? "Unencrypted"
      : "Pending";
}

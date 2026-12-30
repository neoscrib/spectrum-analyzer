export const encryptionLabel = (encrypted: boolean | null): string => {
  if (encrypted === true) {
    return "Encrypted";
  }
  if (encrypted === false) {
    return "Unencrypted";
  }
  return "Pending";
};

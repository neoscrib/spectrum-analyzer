/** Allow the browser to consume the URL before revoking it. */
export const downloadBlob = (
  filename: string,
  blob: Blob,
  releaseAfterMs = 1000
): void => {
  const anchor = document.createElement("a");
  const url = URL.createObjectURL(blob);
  try {
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), releaseAfterMs);
  }
};

export const downloadText = (
  filename: string,
  text: string,
  type: string
): void => {
  downloadBlob(filename, new Blob([text], {type}));
};

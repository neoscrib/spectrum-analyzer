export const frequency = (hz: number | null): string =>
  hz === null ? "Unresolved" : (hz / 1e6).toFixed(6);

export const channelName = (id: number): string => `${id >> 12}-${id & 0xfff}`;

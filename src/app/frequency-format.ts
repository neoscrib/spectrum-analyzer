export const mhz = (hz: number): string => (hz / 1e6).toFixed(4);
export const spanLabel = (hz: number): string =>
  hz >= 1e6 ? `${(hz / 1e6).toFixed(1)} MHz` : `${hz / 1000} kHz`;

export interface Inspection {
  firstBit: number;
  endBit: number;
  interval?: number;
}

const durationFormat = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1
});

export const micros = (value: number): string => durationFormat.format(value);

export const overlaps = (
  hover: Inspection | null,
  first: number,
  end: number
): boolean => !!hover && first < hover.endBit && end > hover.firstBit;

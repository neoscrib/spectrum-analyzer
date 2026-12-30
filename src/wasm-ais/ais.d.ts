export interface AisModule {
  HEAPU8: Uint8Array;
  UTF8ToString(pointer: number): string;
  _ais_init(rate: number, center: number, format: number, mask: number): number;
  _ais_process(
    receiver: number,
    pointer: number,
    bytes: number,
    firstSample: number
  ): number;
  _ais_take(receiver: number): number;
  _ais_stats(receiver: number): number;
  _ais_free(receiver: number): void;
  _malloc(bytes: number): number;
  _free(pointer: number): void;
}
export default function createAis(options?: {
  locateFile?: (path: string) => string;
  wasmBinary?: Uint8Array;
}): Promise<AisModule>;

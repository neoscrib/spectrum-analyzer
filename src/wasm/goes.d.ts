/* tslint:disable */
/* eslint-disable */

export class GoesReceiver {
    free(): void;
    [Symbol.dispose](): void;
    carrier_hz(): number;
    constellation(): Float32Array;
    corrected(): number;
    locked(): boolean;
    constructor(rate: number, offset: number, format: number);
    process(bytes: Uint8Array | number[]): Uint8Array;
    quality(): number;
    rejected(): number;
    valid(): number;
    viterbi_errors(): number;
}

export function inflate_emwin(input: Uint8Array | number[], size: number): Uint8Array;

export function rice_line(input: Uint8Array | number[], width: number, block: number, options: number): Uint8Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_goesreceiver_free: (a: number, b: number) => void;
    readonly goesreceiver_carrier_hz: (a: number) => number;
    readonly goesreceiver_constellation: (a: number) => [number, number];
    readonly goesreceiver_corrected: (a: number) => number;
    readonly goesreceiver_locked: (a: number) => number;
    readonly goesreceiver_new: (a: number, b: number, c: number) => [number, number, number];
    readonly goesreceiver_process: (a: number, b: number, c: number) => [number, number];
    readonly goesreceiver_quality: (a: number) => number;
    readonly goesreceiver_rejected: (a: number) => number;
    readonly goesreceiver_valid: (a: number) => number;
    readonly goesreceiver_viterbi_errors: (a: number) => number;
    readonly inflate_emwin: (a: number, b: number, c: number) => [number, number];
    readonly rice_line: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;

/* tslint:disable */
/* eslint-disable */

export class DmrVocoder {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Three over-air voice slots per 60 ms burst. Output is mono 8 kHz.
     */
    decode(burst: Uint8Array | number[]): Float32Array;
    /**
     * One to four contiguous 20 ms AMBE+2 slots, including NXDN half-frames.
     */
    decode_slots(burst: Uint8Array | number[]): Float32Array;
    constructor();
    readonly concealed: number;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_dmrvocoder_free: (a: number, b: number) => void;
    readonly dmrvocoder_concealed: (a: number) => number;
    readonly dmrvocoder_decode: (a: number, b: number, c: number) => [number, number];
    readonly dmrvocoder_decode_slots: (a: number, b: number, c: number) => [number, number];
    readonly dmrvocoder_new: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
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

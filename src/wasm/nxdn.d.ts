/* tslint:disable */
/* eslint-disable */

export class NxdnReceiver {
    free(): void;
    [Symbol.dispose](): void;
    constructor();
    process(iq: Float32Array | number[]): string;
    readonly rejected: number;
}

export class NxdnTestSource {
    free(): void;
    [Symbol.dispose](): void;
    constructor(ran?: number | null);
    process(center: number, count: number): Uint8Array;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_nxdnreceiver_free: (a: number, b: number) => void;
    readonly __wbg_nxdntestsource_free: (a: number, b: number) => void;
    readonly nxdnreceiver_new: () => number;
    readonly nxdnreceiver_process: (a: number, b: number, c: number) => [number, number];
    readonly nxdnreceiver_rejected: (a: number) => number;
    readonly nxdntestsource_new: (a: number) => number;
    readonly nxdntestsource_process: (a: number, b: number, c: number) => [number, number];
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

/* tslint:disable */
/* eslint-disable */

export class GpsReceiver {
    free(): void;
    [Symbol.dispose](): void;
    cancel_remote(): void;
    diagnostics(): string;
    constructor(config: string, sample_rate: number, offset: number, format: number);
    process(iq: Uint8Array | number[], first_sample: number): number;
    /**
     * Called only at live receiver startup, including an empty cold start.
     * Only the selected signal can supply orbits. The other signal can
     * prioritize a PRN for acquisition after the same validity checks.
     */
    restore_ephemerides(json: string, unix_ms: number, other_band?: string | null): number;
    search(budget: number): void;
    search_prn(): number;
    /**
     * False ends the job, including a cancelled scan after a loss/reset.
     */
    search_progress(cells: number, result?: string | null): boolean;
    /**
     * Called only with no search request outstanding. Each dwell is sent
     * once, even when it takes many block budgets to finish the scan.
     */
    search_window(): Float32Array | undefined;
    status(): string;
    verify_hz(): number | undefined;
}

/**
 * Owned by the separate worker. No tracking, navigation or live IQ queue.
 */
export class GpsSearch {
    free(): void;
    [Symbol.dispose](): void;
    begin(prn: number, end: number, check_hz: number | null | undefined, data: Float32Array | number[]): void;
    correlations(values: Float32Array | number[]): string | undefined;
    constructor(config: string, sample_rate: number);
    /**
     * First row is the conjugated replica, then one row per fractional
     * offset and dwell. A failed GPU attempt never consumes a search cell.
     */
    spectra(): Float32Array;
    step(): string | undefined;
}

export class GpsTestSource {
    free(): void;
    [Symbol.dispose](): void;
    constructor();
    process(center: number, count: number): Uint8Array;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_gpsreceiver_free: (a: number, b: number) => void;
    readonly __wbg_gpssearch_free: (a: number, b: number) => void;
    readonly __wbg_gpstestsource_free: (a: number, b: number) => void;
    readonly gpsreceiver_cancel_remote: (a: number) => void;
    readonly gpsreceiver_diagnostics: (a: number) => [number, number];
    readonly gpsreceiver_new: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly gpsreceiver_process: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly gpsreceiver_restore_ephemerides: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly gpsreceiver_search: (a: number, b: number) => void;
    readonly gpsreceiver_search_prn: (a: number) => number;
    readonly gpsreceiver_search_progress: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly gpsreceiver_search_window: (a: number) => [number, number];
    readonly gpsreceiver_status: (a: number) => [number, number];
    readonly gpsreceiver_verify_hz: (a: number) => [number, number];
    readonly gpssearch_begin: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly gpssearch_correlations: (a: number, b: number, c: number) => [number, number, number, number];
    readonly gpssearch_new: (a: number, b: number, c: number) => [number, number, number];
    readonly gpssearch_spectra: (a: number) => [number, number, number, number];
    readonly gpssearch_step: (a: number) => [number, number, number, number];
    readonly gpstestsource_new: () => number;
    readonly gpstestsource_process: (a: number, b: number, c: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __externref_table_dealloc: (a: number) => void;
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

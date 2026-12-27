/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const __wbg_gpsreceiver_free: (a: number, b: number) => void;
export const __wbg_gpssearch_free: (a: number, b: number) => void;
export const __wbg_gpstestsource_free: (a: number, b: number) => void;
export const gpsreceiver_cancel_remote: (a: number) => void;
export const gpsreceiver_diagnostics: (a: number) => [number, number];
export const gpsreceiver_new: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
export const gpsreceiver_process: (a: number, b: number, c: number, d: number) => [number, number, number];
export const gpsreceiver_restore_ephemerides: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
export const gpsreceiver_search: (a: number, b: number) => void;
export const gpsreceiver_search_prn: (a: number) => number;
export const gpsreceiver_search_progress: (a: number, b: number, c: number, d: number) => [number, number, number];
export const gpsreceiver_search_window: (a: number) => [number, number];
export const gpsreceiver_status: (a: number) => [number, number];
export const gpsreceiver_verify_hz: (a: number) => [number, number];
export const gpssearch_begin: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
export const gpssearch_new: (a: number, b: number, c: number) => [number, number, number];
export const gpssearch_step: (a: number) => [number, number, number, number];
export const gpstestsource_new: () => number;
export const gpstestsource_process: (a: number, b: number, c: number) => [number, number];
export const __wbindgen_externrefs: WebAssembly.Table;
export const __wbindgen_free: (a: number, b: number, c: number) => void;
export const __wbindgen_malloc: (a: number, b: number) => number;
export const __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
export const __externref_table_dealloc: (a: number) => void;
export const __wbindgen_start: () => void;

// Import through Vite's module graph so the fixture observes the same
// hardware and decisions as the UI after hot updates to the runtime.
export { drainReports, hardware } from "../src/gpu/runtime.ts";

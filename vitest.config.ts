import { defineConfig } from "vitest/config";
// Downloaded native build trees in artifacts/ include upstream tests that are
// not application tests (and require unrelated native Node addons).
export default defineConfig({ test: { include: ["src/**/*.test.{ts,tsx}"] } });

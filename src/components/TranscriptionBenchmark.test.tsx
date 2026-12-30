// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {setup} from "../transcription/transcription.fixture";
import {TranscriptionBenchmark} from "./TranscriptionBenchmark";

it("blocks benchmarks until a speech model is ready", () => {
  const {controller} = setup();
  const view = (ready: boolean) => (
    <TranscriptionBenchmark
      controller={controller}
      state={
        ready
          ? {...controller.getSnapshot(), phase: "ready"}
          : controller.getSnapshot()
      }
      setError={vi.fn<() => void>()}
    />
  );
  const ui = render(view(false));
  expect(ui.getByLabelText("Benchmark speech WAV")).toHaveProperty(
    "disabled",
    true
  );
  ui.rerender(view(true));
  expect(ui.getByLabelText("Benchmark speech WAV")).toHaveProperty(
    "disabled",
    false
  );
});

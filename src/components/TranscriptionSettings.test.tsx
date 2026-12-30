// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, render, fireEvent} from "@testing-library/react";
import {setup} from "../transcription/transcription.fixture";
import {TranscriptionSettings} from "./TranscriptionSettings";

afterEach(cleanup);

it("reports progress and cancels only the in-flight model download", () => {
  const {controller} = setup();
  const abort = new AbortController();
  const update = vi.fn<() => void>();
  const ui = render(
    <TranscriptionSettings
      draft={controller.getConfig()}
      update={update}
      cached={[]}
      busy={false}
      modelDownload={vi.fn<(id: string) => Promise<void>>()}
      run={vi.fn<(fn: () => Promise<unknown>) => Promise<void>>()}
      controller={controller}
      apply={vi.fn<() => Promise<void>>()}
      state={controller.getSnapshot()}
      receivers={[]}
      downloadId="local-model"
      downloadAbort={{current: abort}}
      modelProgress={0.4}
    />
  );
  expect(ui.getByText(/local-model · 40%/)).toBeTruthy();
  fireEvent.click(ui.getByText("Cancel download"));
  expect(abort.signal.aborted).toBe(true);
  expect(update).not.toHaveBeenCalled();
});

it("hides retention limits until opt-in and protects the currently active models", () => {
  const {controller} = setup();
  const active = controller.getConfig();
  const draft = {...active, model: "tiny.en", vad: false};
  const ui = render(
    <TranscriptionSettings
      draft={draft}
      update={vi.fn<() => void>()}
      cached={[active.model, "silero-v6.2.0", draft.model]}
      busy={false}
      modelDownload={vi.fn<(id: string) => Promise<void>>()}
      run={vi.fn<(fn: () => Promise<unknown>) => Promise<void>>()}
      controller={controller}
      apply={vi.fn<() => Promise<void>>()}
      state={{...controller.getSnapshot(), enabled: true}}
      receivers={[]}
      downloadId=""
      downloadAbort={{current: null}}
      modelProgress={null}
    />
  );
  fireEvent.click(ui.getByText("Models & transcription settings"));
  expect(ui.queryByLabelText("Retention (hours)")).toBeNull();
  const remove = (id: string) =>
    ui.getByRole("button", {name: `Delete cached ${id}`});
  expect(remove(active.model)).toHaveProperty("disabled", true);
  expect(remove("silero-v6.2.0")).toHaveProperty("disabled", true);
  expect(remove(draft.model)).toHaveProperty("disabled", false);
});

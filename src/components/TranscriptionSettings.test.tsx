// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {setup} from "../transcription/transcription.fixture";
import {TranscriptionSettings} from "./TranscriptionSettings";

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

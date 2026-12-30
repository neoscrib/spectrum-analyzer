// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, render, fireEvent} from "@testing-library/react";
import {setup} from "../transcription/transcription.fixture";
import {SpeechModelPicker} from "./SpeechModelPicker";

afterEach(cleanup);

it("converts thread input to a number and forwards VAD changes", () => {
  const {controller} = setup();
  const update = vi.fn<() => void>();
  const ui = render(
    <SpeechModelPicker
      draft={controller.getConfig()}
      update={update}
      cached={[]}
      busy={false}
      modelDownload={vi.fn<(id: string) => Promise<void>>()}
      run={vi.fn<(fn: () => Promise<unknown>) => Promise<void>>()}
      controller={controller}
    />
  );
  fireEvent.change(ui.getByLabelText("Inference threads"), {
    target: {value: "3"}
  });
  expect(update).toHaveBeenCalledWith("threads", 3);
  fireEvent.click(ui.getByLabelText("Use Silero VAD"));
  expect(update).toHaveBeenCalledWith("vad", !controller.getConfig().vad);
});

it("shows offline availability and disables detection controls independently of the speech model", () => {
  const {controller} = setup();
  const draft = {...controller.getConfig(), vad: false};
  const ui = render(
    <SpeechModelPicker
      draft={draft}
      update={vi.fn<() => void>()}
      cached={[draft.model]}
      busy={false}
      modelDownload={vi.fn<(id: string) => Promise<void>>()}
      run={vi.fn<(fn: () => Promise<unknown>) => Promise<void>>()}
      controller={controller}
    />
  );
  expect(ui.getByText("Available offline")).toBeTruthy();
  expect(
    ui.queryByRole("button", {name: "Download selected model"})
  ).toBeNull();
  expect(ui.getByRole("button", {name: "Download VAD model"})).toHaveProperty(
    "disabled",
    true
  );
  expect(ui.getByLabelText("VAD threshold")).toHaveProperty("disabled", true);
  expect(ui.getByLabelText("Import speech model")).toHaveProperty(
    "disabled",
    false
  );
});

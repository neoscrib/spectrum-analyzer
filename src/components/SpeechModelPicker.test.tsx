// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {setup} from "../transcription/transcription.fixture";
import {SpeechModelPicker} from "./SpeechModelPicker";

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

// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {transcriptionDefaults} from "../transcription/config";
import {receiver} from "../transcription/transcription.fixture";
import {SpeechReceivers} from "./SpeechReceivers";

it("keeps receiver overrides when changing a boundary or opting in to a channel", () => {
  const update = vi.fn<() => void>();
  const draft = {
    ...transcriptionDefaults,
    receivers: {[receiver.id]: {enabled: false, prompt: "Local airport"}}
  };
  const ui = render(
    <SpeechReceivers draft={draft} update={update} receivers={[receiver]} />
  );
  fireEvent.click(ui.getByText("Transmission boundaries"));
  fireEvent.change(ui.getByLabelText("Pre-roll (ms)"), {
    target: {value: "600"}
  });
  expect(update).toHaveBeenCalledWith("preRollMs", 600);
  fireEvent.click(ui.getByText("Receiver preferences (1)"));
  fireEvent.click(ui.getByLabelText(`Transcribe ${receiver.label}`));
  expect(update).toHaveBeenCalledWith("receivers", {
    [receiver.id]: {enabled: true, prompt: "Local airport"}
  });
  fireEvent.change(ui.getByLabelText(`Prompt for ${receiver.label}`), {
    target: {value: ""}
  });
  expect(update).toHaveBeenCalledWith("receivers", {
    [receiver.id]: {enabled: false, prompt: undefined}
  });
});

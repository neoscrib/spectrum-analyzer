// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, waitFor} from "@testing-library/react";
import {setup} from "../transcription/transcription.fixture";
import {TranscriptionPanel} from "./TranscriptionPanel";

it("opening the panel reads local models without initializing inference", async () => {
  const {controller, provider} = setup();
  const initialize = vi.spyOn(provider, "initialize");
  const list = vi.spyOn(controller.models, "list").mockResolvedValue([]);
  const ui = render(
    <TranscriptionPanel supported={false} controller={controller} />
  );
  expect(list).not.toHaveBeenCalled();
  expect(ui.queryByRole("button", {name: "Local transcription"})).toBeNull();
  ui.rerender(<TranscriptionPanel supported controller={controller} />);
  await waitFor(() => expect(list).toHaveBeenCalledOnce());
  expect(ui.getByLabelText("Enable local transcription")).toHaveProperty(
    "checked",
    false
  );
  expect(initialize).not.toHaveBeenCalled();
});

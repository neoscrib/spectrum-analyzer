import type {SearchPort} from "../find-frequency/workflow";
import type {Candidate} from "../find-frequency/model";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {sourceDefaults} from "../sources/model";
import {FindFrequency} from "./FindFrequency";

it("edits the search without taking the receiver and clears overlays when closed", () => {
  const acquire = vi.fn<() => SearchPort>();
  const publish = vi.fn<() => void>();
  const ui = render(
    <FindFrequency
      settings={defaults}
      receiver={sourceDefaults("rtl")}
      live
      disabled={false}
      onAcquire={acquire}
      onCandidates={publish}
      onTune={vi.fn<(c: Candidate) => Promise<void>>()}
    />
  );
  const toggle = ui.getByRole("button", {name: "Find Frequency"});
  fireEvent.click(toggle);
  fireEvent.click(ui.getByText("Add range"));
  expect(ui.getByLabelText("Range 2 start MHz")).toBeTruthy();
  fireEvent.click(toggle);
  expect(publish).toHaveBeenCalledWith([]);
  expect(acquire).not.toHaveBeenCalled();
});

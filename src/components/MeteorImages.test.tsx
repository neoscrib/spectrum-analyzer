import type {NoteTarget} from "../library/db";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import {strip} from "../test/meteor";
import {MeteorImages} from "./MeteorImages";

it("selects the requested channel and its matching raw PNG export", () => {
  const ui = render(
    <MeteorImages
      capture={undefined}
      images={[strip, {...strip, apid: 65}]}
      passSettings={defaults}
      status={null}
      source="idle"
      onNote={vi.fn<(target: NoteTarget) => void>()}
    />
  );
  fireEvent.click(ui.getByRole("button", {name: /CH 2 ·/}));
  expect(ui.getByLabelText("Export APID 65 PNG")).toBeTruthy();
  expect(ui.queryByLabelText("Export APID 64 PNG")).toBeNull();
});

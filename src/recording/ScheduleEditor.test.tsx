// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaults} from "../model";
import "fake-indexeddb/auto";
import {ScheduleEditor} from "./ScheduleEditor";

it("switches between calendar and ISO entry without losing the duration", () => {
  const ui = render(
    <ScheduleEditor
      target={{settings: defaults, monitor: null, generated: false}}
      kind="wav"
      opus={false}
      seconds={60}
      format="cu8"
      save={async () => {}}
      close={() => {}}
    />
  );
  const initial = ui.getByLabelText("Duration amount").getAttribute("value");
  fireEvent.click(ui.getByText(/ISO 8601/));
  expect(ui.queryByLabelText("Duration amount")).toBeNull();
  fireEvent.click(ui.getByText("Calendar"));
  expect(ui.getByLabelText("Duration amount").getAttribute("value")).toBe(
    initial
  );
});

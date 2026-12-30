// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import type {Interval} from "./interval";
import {RecurrenceFields} from "./RecurrenceFields";

it("converts duration amounts in minutes to seconds", () => {
  const update = vi.fn<(p: Partial<Interval>) => void>();
  const ui = render(
    <RecurrenceFields
      fields={{start: "2026-12-01T00:00:00", seconds: 60, every: 1}}
      offset=""
      update={update}
      scale={60}
      setScale={() => {}}
      minute={false}
      setMinute={() => {}}
    />
  );
  fireEvent.change(ui.getByLabelText("Duration amount"), {
    target: {value: "3"}
  });
  expect(update).toHaveBeenCalledWith({seconds: 180});
});

// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {defaults} from "../model";
import "fake-indexeddb/auto";
import {Schedules} from "./Schedules";

it("prevents scheduling when persistent file storage is unavailable", () => {
  const ui = render(
    <Schedules
      target={{settings: defaults, monitor: null, generated: false}}
      kind="wav"
      opus={false}
      seconds={60}
      format="cu8"
      busy={false}
      active={false}
      onRun={async () => "done"}
    />
  );
  expect(
    ui
      .getByRole("button", {name: /Schedule recording/})
      .hasAttribute("disabled")
  ).toBe(true);
  ui.unmount();
});

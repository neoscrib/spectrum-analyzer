// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {alertRecord} from "../same/same.fixture";
import {SameRow} from "./SameRow";

it("shows the decoded county and purge time separately from message termination", () => {
  const ui = render(
    <table>
      <tbody>
        <SameRow record={alertRecord()} />
      </tbody>
    </table>
  );
  expect(ui.getByText(/Kanabec/)).toBeTruthy();
  expect(ui.getByText("Message purge · UTC")).toBeTruthy();
  expect(ui.queryByText(/Message terminated/)).toBeNull();
});

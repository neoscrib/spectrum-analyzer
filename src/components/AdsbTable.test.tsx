// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {plane} from "../test/tracking";
import {defaults} from "../model";

import {AdsbTable} from "./AdsbTable";

it("sorts by ICAO and selects an aircraft only once per button activation", () => {
  const select = vi.fn<(id: string) => void>();
  const other = {...plane, id: "other", address: "000001", lastSeen: 1};
  const ui = render(
    <AdsbTable
      now={2}
      aircraft={[plane, other]}
      settings={defaults}
      selected={null}
      select={select}
    />
  );
  const first = () => ui.getAllByRole("row").at(1)?.textContent;
  expect(first()).toContain(plane.address);
  fireEvent.click(ui.getByRole("button", {name: /Sort by ICAO/}));
  expect(first()).toContain(other.address);
  fireEvent.click(ui.getByText(other.address));
  expect(select).toHaveBeenCalledExactlyOnceWith(other.id);
});

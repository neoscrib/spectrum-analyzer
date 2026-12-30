// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import "../test/dialog";
import {P25RadioId} from "./P25RadioId";
import {P25RadioAliasProvider} from "./P25RadioAliasProvider";

it("saves a specific alias without replacing the inherited radio range", () => {
  const aliases = [{id: 100, max: 200, name: "Team", group: "Field"}];
  const save = vi.fn<() => void>();
  const ui = render(
    <P25RadioAliasProvider aliases={aliases} onChange={save}>
      <P25RadioId id={175} />
    </P25RadioAliasProvider>
  );
  fireEvent.click(ui.getByText("Team"));
  fireEvent.change(ui.getByLabelText("Radio alias"), {target: {value: "Lead"}});
  fireEvent.click(ui.getByText("Save alias"));
  expect(save).toHaveBeenCalledWith(
    expect.arrayContaining([
      aliases[0],
      expect.objectContaining({id: 175, name: "Lead"})
    ])
  );
});

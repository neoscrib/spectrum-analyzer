// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {RadioAliases} from "./radio-alias-context";
import {P25RadioId} from "./P25RadioId";

it("provides no editor outside a site and keeps nested directories independent", () => {
  const edit = vi.fn<() => void>();
  const ui = render(
    <>
      <P25RadioId id={12} />
      <RadioAliases.Provider
        value={{resolve: () => ({id: 12, name: "Local", group: ""}), edit}}
      >
        <P25RadioId id={12} />
      </RadioAliases.Provider>
    </>
  );
  expect(ui.getAllByText("12")).toHaveLength(2);
  fireEvent.click(ui.getByRole("button"));
  expect(edit).toHaveBeenCalledWith(12);
});

import type {RadioAlias} from "../p25/radio-aliases";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {RadioAliases} from "./radio-alias-context";
import {P25RadioId} from "./P25RadioId";

it("does not present a reserved or out-of-range address as an editable radio", () => {
  const ui = render(
    <RadioAliases.Provider
      value={{
        resolve: vi.fn<(id: number) => RadioAlias | undefined>(),
        edit: vi.fn<(id: number) => void>()
      }}
    >
      <P25RadioId id={0} />
      <P25RadioId id={0x1000000} />
    </RadioAliases.Provider>
  );
  expect(ui.queryByRole("button")).toBeNull();
  expect(ui.getAllByText(/—/)).toHaveLength(1);
});

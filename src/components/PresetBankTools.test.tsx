// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {starterLibrary} from "../presets/model";
import {required} from "../required";
import {PresetBankTools} from "./PresetBankTools";

const library = starterLibrary();
const bank = required(library.banks[0]);
it("creates a trimmed bank and selects its new ID", () => {
  let next = library;
  const setLibrary: React.Dispatch<React.SetStateAction<typeof library>> = (
    value
  ) => {
    next = typeof value === "function" ? value(next) : value;
  };
  const select = vi.fn<() => void>();
  const ui = render(
    <PresetBankTools
      library={library}
      bank={bank}
      setLibrary={setLibrary}
      setBankId={select}
      setError={vi.fn<() => void>()}
      scan={false}
      pending={false}
    />
  );
  fireEvent.change(ui.getByLabelText("New bank name"), {
    target: {value: "  Local  "}
  });
  fireEvent.click(ui.getByText("Create bank"));
  const added = next.banks.at(-1);
  expect(added).toMatchObject({name: "Local", presets: []});
  expect(select).toHaveBeenCalledWith(added?.id);
});

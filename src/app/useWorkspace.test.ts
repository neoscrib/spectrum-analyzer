// @vitest-environment jsdom
import {it, expect} from "vitest";
import {act} from "@testing-library/react";

import {mountAnalyzer} from "../test/AnalyzerHarness";

it("opens a linked library note without leaving both drawers open", () => {
  const ui = mountAnalyzer();
  const {model} = ui;
  act(() => model().workspace.setLibraryId("asset"));
  act(() => model().workspace.openNote({id: "note"}));
  expect(model().workspace).toMatchObject({
    libraryId: undefined,
    notesOpen: true,
    noteTarget: {id: "note"}
  });
});

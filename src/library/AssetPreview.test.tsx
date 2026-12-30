// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {asset} from "../test/notebook";
import {AssetPreview} from "./AssetPreview";

it("defers fetching the preview until the operator expands it", async () => {
  const ui = render(<AssetPreview item={asset} expanded={false} />);
  expect(ui.queryByText(/Preview unavailable/)).toBeNull();
  fireEvent.click(ui.getByText("Preview"));
  expect(await ui.findByText(/Preview unavailable/)).toBeTruthy();
});

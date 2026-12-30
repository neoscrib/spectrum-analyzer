// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";
import {asset} from "../test/notebook";
import {Media} from "./Media";

it("reports a missing local preview with the original filename", async () => {
  const ui = render(<Media item={asset} />);
  expect(await ui.findByText(/Preview unavailable/)).toHaveProperty(
    "textContent",
    expect.stringContaining(asset.name)
  );
});

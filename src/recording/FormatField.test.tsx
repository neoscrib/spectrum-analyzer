// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render} from "@testing-library/react";

import {FormatField} from "./FormatField";

it("disables audio formats on a data-only decoder and keeps IQ available", () => {
  const ui = render(
    <FormatField value="iq" change={() => {}} audio={false} opus />
  );
  const options = ui.getAllByRole("option");
  expect(
    options
      .filter((o) => !o.hasAttribute("disabled"))
      .map((o) => o.getAttribute("value"))
  ).toEqual(["iq"]);
});

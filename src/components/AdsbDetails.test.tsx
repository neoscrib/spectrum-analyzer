import {expect, it} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {plane, airborne} from "../test/tracking";

import {AdsbDetails} from "./AdsbDetails";

it("computes capture UTC and labels stale positions", () => {
  const html = renderToStaticMarkup(
    <AdsbDetails batch={airborne} chosen={plane} now={19} />
  );
  expect(html).toContain("2026-01-01T00:00:02.000Z");
  expect(html).toContain("STALE");
  expect(html).toContain("Global even/odd CPR");
});

import {expect, it} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {maritime} from "../test/tracking";
import {defaults} from "../model";

import {AisDiagnostics} from "./AisDiagnostics";

it("shows receiver gap and drop counters and uses the recorded sample rate", () => {
  const html = renderToStaticMarkup(
    <AisDiagnostics
      b={maritime}
      settings={{...defaults, sampleRate: 1000000}}
      backlog={3}
    />
  );
  expect(html).toContain("Stream discontinuities: 3");
  expect(html).toContain("output drops: 1");
  expect(html).toContain("2.4 MSPS");
});

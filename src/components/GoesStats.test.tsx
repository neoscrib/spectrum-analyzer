import {expect, it} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {GoesStats} from "./GoesStats";

it("shows an unknown carrier offset until frame lock and reports per-channel counts", () => {
  const stats = {
    rate: 2400000,
    seconds: 5,
    source: "test" as const,
    locked: false,
    offset: -120.7,
    quality: 0.81,
    valid: 5,
    rejected: 1,
    corrected: 4,
    viterbi: 20,
    constellation: new Float32Array(),
    idle: 1,
    missing: 0,
    packets: 0,
    crcErrors: 0,
    discarded: 0,
    lines: 0,
    files: 0,
    channels: {4: 6}
  };
  const before = renderToStaticMarkup(<GoesStats s={stats} />);
  expect(before).not.toContain("-121 Hz");
  expect(before).toContain("VC 4 · 6");
  expect(
    renderToStaticMarkup(<GoesStats s={{...stats, locked: true}} />)
  ).toContain("-121 Hz");
});

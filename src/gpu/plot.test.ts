import {expect, it} from "vitest";
import {openPlot} from "./plot";

it("does not allocate graphics resources when the CPU is selected", async () => {
  const g = {
    width: 800,
    chart: 260,
    water: 200,
    height: 500,
    historyHeight: 200,
    dpr: 1,
    span: 600000,
    rate: 2400000,
    count: 8192
  };
  expect(await openPlot("cpu", g, [])).toBeUndefined();
});

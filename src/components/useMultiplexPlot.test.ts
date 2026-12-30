// @vitest-environment jsdom
import {expect, it} from "vitest";
import {renderHook, act} from "@testing-library/react";

import {useMultiplexPlot} from "./useMultiplexPlot";

it("retains vertical zoom while a collapsed view changes audio source", () => {
  const data = {current: null};
  const ui = renderHook(
    ({active}) =>
      useMultiplexPlot({data, active, expanded: false, acceleration: "cpu"}),
    {initialProps: {active: true}}
  );
  act(() => ui.result.current.setRange(40));
  ui.rerender({active: false});
  expect(ui.result.current.range).toBe(40);
});

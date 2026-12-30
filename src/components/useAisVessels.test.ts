// @vitest-environment jsdom
import {expect, it} from "vitest";
import {renderHook, act} from "@testing-library/react";
import {ship, maritime} from "../test/tracking";
import {aisDefaults} from "../ais/model";

import {useAisVessels} from "./useAisVessels";

it("filters vessel names case-insensitively and drops expired records", () => {
  const {result, rerender} = renderHook(
    (now: number) => useAisVessels({o: aisDefaults, now, b: maritime}),
    {initialProps: 8}
  );
  act(() => result.current.setFilter("moon"));
  expect(result.current.rows).toEqual([ship]);
  act(() => result.current.setFilter("venus"));
  expect(result.current.rows).toHaveLength(0);
  act(() => result.current.setFilter(""));
  rerender(1300);
  expect(result.current.rows).toHaveLength(0);
});

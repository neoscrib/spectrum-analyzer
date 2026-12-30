// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, renderHook, fireEvent} from "@testing-library/react";
import {newSite} from "../p25/profiles";
import {useState} from "react";
import {rule} from "../p25/p25.fixture";
import {P25TalkgroupTable} from "./P25TalkgroupTable";

const control = 851125000;
const config = newSite(control);
it("stores per-group mute without changing the remaining policy", () => {
  const initial = {...config, rules: [rule(1), rule(2)]};
  const {result} = renderHook(() => useState(initial));
  const ui = render(
    <P25TalkgroupTable
      config={initial}
      rows={initial.rules}
      seen={[]}
      onChange={result.current[1]}
      page={0}
      audioGroups={new Set()}
    />
  );
  fireEvent.click(ui.getByLabelText("Listen to 1"));
  expect(result.current[0].rules).toEqual([rule(1, false), rule(2)]);
  expect(result.current[0].defaultListen).toBe(true);
});

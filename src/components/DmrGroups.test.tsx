// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, renderHook, fireEvent} from "@testing-library/react";
import {batch, voice} from "../dmr/model.fixture";
import {useState} from "react";
import type {Preferences} from "./DmrVoice";
import {DmrGroups} from "./DmrGroups";

it("muting one talkgroup leaves individual calls and unlisted traffic enabled", () => {
  const {result} = renderHook(() =>
    useState<Preferences>({
      defaultListen: true,
      listen: {},
      privateCalls: true,
      names: {}
    })
  );
  const ui = render(
    <DmrGroups
      calls={[voice]}
      batch={batch}
      {...result.current[0]}
      prefs={result.current[0]}
      setPrefs={result.current[1]}
    />
  );
  fireEvent.click(ui.getByLabelText("Listen to talkgroup 42"));
  expect(result.current[0]).toMatchObject({
    listen: {42: false},
    defaultListen: true,
    privateCalls: true
  });
});

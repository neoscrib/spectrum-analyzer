// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, renderHook, fireEvent} from "@testing-library/react";
import {useState} from "react";
import {DEFAULT_REPLAY} from "../meteor/replay";
import type {ReplayOptions} from "../meteor/types";
import {MeteorReplayOptions} from "./MeteorReplayOptions";

it("clearing duration means replay to EOF while retaining manual bias", () => {
  const initial = {
    ...DEFAULT_REPLAY,
    durationSeconds: 20,
    frequencyOffsetHz: -2607
  };
  const {result} = renderHook(() => useState<ReplayOptions>(initial));
  const ui = render(
    <MeteorReplayOptions options={initial} setOptions={result.current[1]} />
  );
  fireEvent.change(ui.getByLabelText("Meteor replay duration"), {
    target: {value: ""}
  });
  expect(result.current[0]).toEqual({...initial, durationSeconds: null});
});

// @vitest-environment jsdom
import {expect, it} from "vitest";
import {render, renderHook, fireEvent} from "@testing-library/react";
import {l2Defaults} from "../gps/model";
import {useState} from "react";
import {GpsAdvanced} from "./GpsAdvanced";

it("allows sixteen tracking channels without altering L2C coherent integration", () => {
  const {result} = renderHook(() => useState(l2Defaults));
  const ui = render(
    <GpsAdvanced
      draft={l2Defaults}
      readOnly={false}
      setDraft={result.current[1]}
      l2
    />
  );
  fireEvent.change(ui.getByLabelText("GPS maximum channels"), {
    target: {value: "16"}
  });
  expect(result.current[0]).toEqual({
    ...l2Defaults,
    maxChannels: 16,
    coherentMs: 20
  });
});

// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, renderHook, fireEvent} from "@testing-library/react";
import {newSite} from "../p25/profiles";
import {useState} from "react";
import type {P25Config} from "../p25/model";
import {P25Playlist} from "./P25Playlist";

const control = 851125000;
const config = newSite(control);
it("updates only the current site name and preserves attached aliases", () => {
  const initial = {...config, radioAliases: [{id: 1, name: "Car", group: ""}]};
  const {result} = renderHook(() => useState<P25Config>(initial));
  const ui = render(
    <P25Playlist
      config={initial}
      control={control}
      seen={[]}
      setNotice={vi.fn<() => void>()}
      setError={vi.fn<() => void>()}
      sites={[]}
      onTune={vi.fn<(hz: number, site?: P25Config) => Promise<boolean>>()}
      onChange={result.current[1]}
    />
  );
  fireEvent.change(ui.getByLabelText("P25 Trunking site name"), {
    target: {value: "North"}
  });
  expect(result.current[0]).toEqual({...initial, siteName: "North"});
});

// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, renderHook, fireEvent} from "@testing-library/react";
import {maritime} from "../test/tracking";
import {aisDefaults} from "../ais/model";
import {useAisVessels} from "./useAisVessels";
import {AisVessels} from "./AisVessels";

it("reports selection once from the keyboard-accessible MMSI button", () => {
  const {result} = renderHook(() =>
    useAisVessels({o: aisDefaults, now: 8, b: maritime})
  );
  const change = vi.fn<(value: React.SetStateAction<string | null>) => void>();
  const ui = render(
    <AisVessels
      view={result.current}
      selected={null}
      setSelected={change}
      o={aisDefaults}
      now={8}
    />
  );
  fireEvent.click(ui.getByRole("button", {name: "123456789"}));
  expect(change).toHaveBeenCalledExactlyOnceWith("123456789");
});

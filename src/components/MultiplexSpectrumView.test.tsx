// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {defaultPlots} from "../plot-settings";
import {MultiplexSpectrumView} from "./MultiplexSpectrumView";

it("publishes an expanded state change without changing DSP options", () => {
  const toggle = vi.fn<() => void>();
  const change = vi.fn<() => void>();
  const ui = render(
    <MultiplexSpectrumView
      data={{current: null}}
      active
      acceleration="cpu"
      options={defaultPlots.multiplex}
      onOptionsChange={change}
      expanded={false}
      onExpandedChange={toggle}
      test={false}
    />
  );
  fireEvent.click(ui.getByRole("button", {name: "Multiplex spectrum"}));
  expect(toggle).toHaveBeenCalledWith(true);
  expect(change).not.toHaveBeenCalled();
});

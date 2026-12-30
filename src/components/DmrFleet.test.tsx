// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {o} from "../dmr/model.fixture";
import {groupFleet, dmrDefaults} from "../dmr/model";
import {DmrFleet} from "./DmrFleet";

it("selects a verified position by its radio ID when a local label is displayed", () => {
  const choose = vi.fn<() => void>();
  const fleet = groupFleet([o], o.at, dmrDefaults);
  const ui = render(
    <DmrFleet
      fleet={fleet}
      selected={null}
      setSelected={choose}
      labels={{[o.id]: "Unit A"}}
      now={o.at}
      sort={{column: 2, asc: false}}
      setSort={vi.fn<() => void>()}
      query=""
      setQuery={vi.fn<() => void>()}
    />
  );
  fireEvent.click(ui.getByText(/Unit A/));
  expect(choose).toHaveBeenCalledWith(o.id);
});

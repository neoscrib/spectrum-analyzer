// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {newSite} from "../p25/profiles";
import {rule} from "../p25/p25.fixture";
import {resolver} from "../p25/model";
import {P25Talkgroups} from "./P25Talkgroups";

const control = 851125000;
const config = newSite(control);
it("filters listed talkgroups by alias while retaining the full policy", () => {
  const policy = {...config, rules: [rule(99), rule(11)]};
  const ui = render(
    <P25Talkgroups
      seen={[]}
      config={policy}
      resolve={resolver(policy)}
      onChange={vi.fn<() => void>()}
      setError={vi.fn<() => void>()}
      test
      audioGroups={new Set()}
    />
  );
  fireEvent.change(ui.getByLabelText("Search talkgroups"), {
    target: {value: "<99>"}
  });
  expect(ui.getByLabelText("Listen to 99")).toBeTruthy();
  expect(ui.queryByLabelText("Listen to 11")).toBeNull();
  expect(policy.rules).toHaveLength(2);
});

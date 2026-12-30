import type {IqReplayRequest} from "../recording/replay";
// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render} from "@testing-library/react";
import {defaults} from "../model";

import {SameRecordings} from "./SameRecordings";

it("hides audio tools when the decoder has no audio or history", () => {
  const ui = render(
    <SameRecordings
      setError={vi.fn<() => void>()}
      setExpanded={vi.fn<() => void>()}
      fileWorker={{current: null}}
      imported={{current: []}}
      settings={defaults}
      supported={false}
      records={[]}
      active={false}
      busy={false}
      replay={null}
      onReplay={vi.fn<(request: IqReplayRequest) => Promise<void>>()}
      onStop={vi.fn<() => Promise<void>>()}
    />
  );
  expect(ui.queryByLabelText("SAME audio WAV")).toBeNull();
});

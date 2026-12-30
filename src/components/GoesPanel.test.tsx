import {expect, it, vi} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {GoesPanel} from "./GoesPanel";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";
import {defaults} from "../model";

it("distinguishes acquisition without imagery from a stopped receiver", () => {
  const view = (active: boolean) =>
    renderToStaticMarkup(
      <ReplayFilesProvider>
        <GoesPanel
          settings={{...defaults, decoder: "goes"}}
          active={active}
          busy={false}
          replay={null}
          archive={null}
          onReplay={vi.fn<() => Promise<void>>()}
          onStop={vi.fn<() => Promise<void>>()}
        />
      </ReplayFilesProvider>
    );
  expect(view(true)).toContain("Acquiring");
  expect(view(true)).toContain("Waiting for imagery");
  expect(view(false)).toContain("Stopped");
  expect(view(false)).not.toContain("Frame lock");
});

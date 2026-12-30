// @vitest-environment jsdom
import {expect, it, vi} from "vitest";
import {render, fireEvent} from "@testing-library/react";
import {asset} from "../test/notebook";
import {Attachments} from "./Attachments";

it("inserts an inline Markdown image without detaching the linked file", () => {
  const insert = vi.fn<(s: string) => void>();
  const remove = vi.fn<(id: string) => void>();
  const ui = render(
    <Attachments
      ids={[asset.id]}
      items={new Map([[asset.id, asset]])}
      editing
      disabled={false}
      onRemove={remove}
      onInsert={insert}
      onFiles={() => {}}
      onLibrary={() => {}}
      onBrowse={() => {}}
    />
  );
  fireEvent.click(ui.getByLabelText("Embed " + asset.name));
  expect(insert.mock.calls[0]?.[0]).toContain(asset.id);
  expect(remove).not.toHaveBeenCalled();
});

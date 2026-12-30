// @vitest-environment jsdom
import {expect, it} from "vitest";
import {renderHook} from "@testing-library/react";

import {useReplayFiles} from "./useReplayFiles";

it("rejects access outside a replay session", () => {
  expect(() => renderHook(() => useReplayFiles())).toThrow(
    /ReplayFilesProvider/
  );
});

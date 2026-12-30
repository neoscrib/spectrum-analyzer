// @vitest-environment jsdom
import {expect, it} from "vitest";
import {renderHook, act} from "@testing-library/react";
import {formatOokDump} from "../ook/model";
import {useDumpSelection} from "./useDumpSelection";

it("offers manual selection when clipboard access is unavailable", async () => {
  const {result} = renderHook(() =>
    useDumpSelection({hover: null, dump: formatOokDump("0101")})
  );
  await act(async () => result.current.copy("binary", "0101"));
  expect(result.current.copied).toBeNull();
  expect(result.current.copyError).toContain("Select the dump text");
});

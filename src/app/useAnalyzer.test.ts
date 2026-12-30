// @vitest-environment jsdom
import {it, expect} from "vitest";
import {renderHook} from "@testing-library/react";
import {useAnalyzer} from "./useAnalyzer";

it("rejects controls rendered outside an active receiver context", () => {
  expect(() => renderHook(() => useAnalyzer())).toThrow("active radio session");
});

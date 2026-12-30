import {expect, it} from "vitest";
import {mb} from "./speech-format";

it("reports model download sizes in binary units", () => {
  expect(mb(1572864)).toBe("1.5 MiB");
});

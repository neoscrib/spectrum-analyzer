import {expect, it} from "vitest";
import {fileBlob} from "./goes-file";

it("chooses graphic types from the payload and copies only the selected bytes", async () => {
  const data = Uint8Array.of(0, 137, 80, 78, 71, 1).subarray(1, 5);
  const file = {
    name: "text.txt",
    kind: "Graphic" as const,
    seconds: 1,
    vc: 1,
    product: 0,
    data
  };
  const blob = fileBlob(file);
  data.fill(0);
  expect(blob.type).toBe("image/png");
  expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([
    137, 80, 78, 71
  ]);
  expect(fileBlob(file).type).toBe("application/octet-stream");
});

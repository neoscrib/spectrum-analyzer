import { expect, it } from "vitest";
import { encryptionLabel } from "./encryption";

it("labels confirmed clear traffic as unencrypted and keeps unconfirmed traffic pending", () => {
  expect([false, true, null].map(encryptionLabel)).toEqual([
    "Unencrypted",
    "Encrypted",
    "Pending",
  ]);
});

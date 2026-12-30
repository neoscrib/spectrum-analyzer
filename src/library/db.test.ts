import {expect, it} from "vitest";
import {openNotebook} from "./db";
import "fake-indexeddb/auto";

it("persists both a note and an empty folder across database connections", async () => {
  const first = await openNotebook();
  await first.put("folders", "Radio", "Radio");
  await first.put("notes", {id: "n", title: "Radio", body: "test", updated: 0});
  first.close();
  const second = await openNotebook();
  try {
    expect(await second.get("folders", "Radio")).toBe("Radio");
    expect((await second.get("notes", "n"))?.body).toBe("test");
  } finally {
    second.close();
  }
});

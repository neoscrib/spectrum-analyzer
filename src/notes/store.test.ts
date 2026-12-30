import {expect, it} from "vitest";
import {readNotebook, writeNote} from "./store";
import "fake-indexeddb/auto";

it("retains the latest edit when another notebook view tries to save stale data", async () => {
  const saved = await writeNote({
    id: "n",
    title: "  Weather ",
    body: "a",
    updated: 0,
    folder: "Radio/Weather"
  });
  await writeNote({...saved, body: "b"});
  await expect(writeNote({...saved, body: "stale"})).rejects.toThrow(
    /changed in another tab/
  );
  const data = await readNotebook();
  expect(data.notes[0]).toMatchObject({title: "Weather", body: "b"});
  expect(data.folders).toContain("Radio");
});

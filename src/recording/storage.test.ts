import {expect, it} from "vitest";
import {downloadSink} from "./storage";

it("prepends the WAV header on close and drops abandoned chunks", async () => {
  const sink = downloadSink("call.wav");
  await sink.write(Uint8Array.of(9));
  await sink.abort();
  await sink.write(Uint8Array.of(2, 3));
  const file = await sink.close(Uint8Array.of(1));
  expect(file?.type).toBe("audio/wav");
  expect(await file?.bytes()).toEqual(Uint8Array.of(1, 2, 3));
});

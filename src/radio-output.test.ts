import type {RecordingState} from "./recording/model";
import {reads, workers, completeReads, stop} from "./radio.fixture";
import {required} from "./required.ts";
import {expect, it, vi} from "vitest";
import {defaults} from "./model";
import {RadioSession} from "./radio";

it("records returned IQ even across policy revisions, excludes stale capture IDs, and finalizes before tuning", async () => {
  const {downloadSink} = await import("./recording/storage");
  const session = new RadioSession();
  const states: RecordingState[] = [];
  session.onRecording = (state) => states.push(state);
  await session.connect({...defaults, decoder: "p25", bandwidth: 12500});
  session.startRecording(downloadSink("test.cu8"), 0);
  await expect(session.recenterP25(defaults.center)).rejects.toThrow(
    /during recording/
  );
  const worker = required(workers[0]);
  const command = worker.messages.find((m) => m.type === "recording" && m.id)!;
  if (command.type !== "recording") {
    throw Error("Missing capture command");
  }
  session.setP25Policy({defaultListen: false, rules: []});
  const frame = {
    type: "processed" as const,
    events: [],
    rms: -10,
    clipping: 0,
    elapsed: 1,
    samples: 2,
    revision: 0
  };
  worker.onmessage?.({
    data: {
      ...frame,
      recording: {id: command.id, data: new Uint8Array([1, 2, 3, 4]).buffer}
    }
  });
  await session.stopRecording();
  const result = states.at(-1)!;
  expect(result.bytes).toBe(4);
  expect(new Uint8Array(await result.blob!.arrayBuffer())).toEqual(
    new Uint8Array([1, 2, 3, 4])
  );
  session.startRecording(downloadSink("second.cu8"), 0);
  worker.onmessage?.({
    data: {
      ...frame,
      recording: {id: command.id, data: new Uint8Array([9, 9]).buffer}
    }
  });
  const next = worker.messages
    .filter((m) => m.type === "recording" && m.id)
    .at(-1)!;
  if (next.type !== "recording") {
    throw Error("Missing capture command");
  }
  worker.onmessage?.({
    data: {
      ...frame,
      recording: {id: next.id, data: new Uint8Array([5, 6]).buffer}
    }
  });
  const updating = session.update({
    ...defaults,
    center: 101e6,
    channel: 101.1e6
  });
  await vi.waitFor(() => expect(states.at(-1)?.phase).toBe("complete"));
  expect(states.at(-1)?.bytes).toBe(2);
  expect(states.at(-1)?.info?.settings.center).toBe(defaults.center);
  expect(states.at(-1)?.reason).toContain("configuration changed");
  await completeReads(8);
  await updating;
  expect(reads).toHaveLength(2);
  session.startRecording(downloadSink("third.cu8"), 0);
  await stop(session);
  expect(states.at(-1)?.phase).toBe("complete");
  expect(states.at(-1)?.reason).toBe("Receiver stopped");
});

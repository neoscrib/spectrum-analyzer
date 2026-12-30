import {it, expect} from "vitest";
import {CaptureRecorder} from "../recording/recorder";
import {info, sink} from "./library.fixture";

it("caps the contiguous prefix at estimated space, independently of the download limit", async () => {
  const storage = sink();
  const rec = new CaptureRecorder(storage, info, 0, () => {}, {
    memory: 2,
    queue: 30
  });
  rec.push(new ArrayBuffer(14));
  await rec.finish("stopped");
  expect(rec.state).toMatchObject({
    phase: "complete",
    bytes: 10,
    written: 10,
    metadataSaved: true,
    reason: "Estimated library space limit reached"
  });
  expect(storage.saveMetadata).toHaveBeenCalledWith(
    rec.state.metadata,
    rec.state.info,
    10
  );
});

it("discards unpublished data when the catalog cannot be saved", async () => {
  const storage = sink();
  storage.saveMetadata = async () => {
    throw Error("out of space");
  };
  const rec = new CaptureRecorder(storage, info, 0, () => {});
  rec.push(new ArrayBuffer(4));
  await rec.finish("done");
  expect(storage.abort).toHaveBeenCalledOnce();
  expect(rec.state).toMatchObject({
    phase: "error",
    dataSaved: false,
    metadataSaved: false
  });
});

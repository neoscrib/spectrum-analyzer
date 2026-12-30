import {expect, it} from "vitest";
import {workerScope} from "../test/worker";
import "../test/decoder";
import {defaults} from "../model";
import {loadGpsWasm} from "./gps-wasm";

it("initializes an independent acquisition instance from the compiled tracker module", async () => {
  const {send, deliver} = workerScope();
  const {compiled, engine} = await loadGpsWasm();
  await import("./gps-search.worker");
  await deliver({
    type: "init",
    compiled,
    engine,
    config: JSON.stringify(defaults.gps),
    sampleRate: 2400000,
    acceleration: "cpu"
  });
  expect(send).toHaveBeenCalledWith({type: "ready"});
});

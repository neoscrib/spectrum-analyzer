import {expect, it, vi} from "vitest";
import {WhisperWasmProvider} from "./provider";
import {ModelStore} from "./model-store";
import {transcriptionDefaults} from "./config";

it("cancels before loading an offline model or launching a worker", async () => {
  const store = new ModelStore();
  const load = vi.spyOn(store, "load");
  const provider = new WhisperWasmProvider(store);
  await expect(
    provider.initialize(transcriptionDefaults, AbortSignal.abort())
  ).rejects.toMatchObject({name: "AbortError"});
  expect(load).not.toHaveBeenCalled();
  await provider.dispose();
});

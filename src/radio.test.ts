import {mocks, device, workers, pair, stop} from "./radio.fixture";
import {required} from "./required.ts";
import {expect, it, vi} from "vitest";
import {defaults} from "./model";
import {RadioSession} from "./radio";

it("keeps ordinary reception available without the optional speech crypto APIs", async () => {
  vi.stubGlobal("crypto", {});
  const session = new RadioSession();
  await session.test(defaults);
  expect(required(workers[0]).messages.some((m) => m.type === "init")).toBe(
    true
  );
  await session.stop();
});

it("changes plot visibility and stereo without retuning, resetting the decoder, or changing the source revision", async () => {
  const session = new RadioSession();
  session.setWfmMultiplex(true);
  session.setSpectrumEnabled(false);
  const plots = {spectrumFps: 15, multiplex: {fps: 20, decayMs: 1000}};
  session.setPlotSettings(plots);
  await session.connect(defaults);
  const worker = required(workers[0]);
  expect(worker.messages[0]).toMatchObject({
    type: "init",
    multiplex: true,
    spectrum: false,
    plots
  });
  device.setCenterFrequency.mockClear();
  device.setGain.mockClear();
  session.setPlotSettings({...plots, spectrumFps: 30});
  session.setSpectrumEnabled(true);
  session.setSpectrumEnabled(false);
  session.setWfmMultiplex(false);
  session.setWfmStereo(false);
  session.setWfmRds(false);
  session.setWfmMultiplex(true);
  expect(worker.messages.slice(1)).toEqual([
    {type: "plot-settings", plots: {...plots, spectrumFps: 30}},
    {type: "spectrum-visibility", enabled: true},
    {type: "spectrum-visibility", enabled: false},
    {type: "wfm-multiplex", enabled: false},
    {type: "wfm-stereo", enabled: false},
    {type: "wfm-rds", enabled: false},
    {type: "wfm-multiplex", enabled: true}
  ]);
  expect(device.setCenterFrequency).not.toHaveBeenCalled();
  expect(device.setGain).not.toHaveBeenCalled();
  const onFrame = vi.fn<RadioSession["onFrame"]>();
  session.onFrame = onFrame;
  worker.onmessage?.({
    data: {
      type: "processed",
      events: [],
      rms: -20,
      clipping: 0,
      elapsed: 5,
      samples: 65536,
      revision: 1
    }
  });
  expect(onFrame).toHaveBeenCalledOnce();
  await stop(session);
});

it("waits for reads before closing USB, then supports reconnecting", async () => {
  const session = new RadioSession();
  await session.connect(defaults);
  const stopping = session.stop();
  expect(device.close).not.toHaveBeenCalled();
  expect(required(workers[0]).terminate).toHaveBeenCalledOnce();
  await pair();
  await stopping;
  expect(device.close).toHaveBeenCalledOnce();
  await session.connect(defaults);
  expect(workers).toHaveLength(2);
  await stop(session);
});

it("releases the receiver when initialization fails and rejects invalid settings before USB", async () => {
  const session = new RadioSession();
  await expect(session.connect({...defaults, span: 5e6})).rejects.toThrow(
    /Displayed bandwidth/
  );
  expect(mocks.get).not.toHaveBeenCalled();
  device.setSampleRate.mockRejectedValueOnce(Error("Sample rate failed"));
  await expect(session.connect(defaults)).rejects.toThrow(/Sample rate failed/);
  expect(device.close).toHaveBeenCalledOnce();
  expect(required(workers[0]).terminate).toHaveBeenCalledOnce();
});

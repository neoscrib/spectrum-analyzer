import {expect, it, vi, afterEach} from "vitest";

vi.mock("workbox-precaching", () => ({
  PrecacheController: class {
    addToCacheList() {}
    createHandlerBoundToURL() {
      return () => {};
    }
  },
  PrecacheRoute: class {}
}));
vi.mock("workbox-core", () => ({clientsClaim: vi.fn<() => void>()}));
vi.mock("workbox-routing", () => ({
  registerRoute: vi.fn<() => void>(),
  NavigationRoute: class {}
}));
afterEach(() => {
  vi.unstubAllGlobals();
});
it("does not replace the worker while another receiver window may be recording", async () => {
  const clients = {
    matchAll: vi.fn<() => Promise<object[]>>().mockResolvedValue([{}, {}])
  };
  const skipWaiting = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const worker = Object.assign(new EventTarget(), {clients, skipWaiting});
  vi.stubGlobal("self", worker);
  await vi.importActual("./sw.js");
  const postMessage = vi.fn<(reply: unknown) => void>();
  const request = async () => {
    const work: Promise<void>[] = [];
    worker.dispatchEvent(
      Object.assign(new Event("message"), {
        ports: [{postMessage}],
        data: {type: "APPLY_UPDATE"},
        waitUntil: (p: Promise<void>) => work.push(p)
      })
    );
    await Promise.all(work);
  };
  await request();
  expect(postMessage).toHaveBeenCalledWith({
    error: expect.stringMatching(/Close other Spectrum windows/)
  });
  expect(skipWaiting).not.toHaveBeenCalled();
  clients.matchAll.mockResolvedValue([{}]);
  await request();
  expect(skipWaiting).toHaveBeenCalledOnce();
  expect(postMessage).toHaveBeenLastCalledWith({ok: true});
});

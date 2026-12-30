import {afterEach, vi, type Mock} from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface WorkerScope {
  send: Mock<(message: unknown, transfer?: Transferable[]) => void>;
  deliver: (data: unknown) => Promise<void>;
  close: () => void;
}
export const workerScope = (): WorkerScope => {
  const send = vi.fn<(message: unknown, transfer?: Transferable[]) => void>();
  const scope: {
    onmessage?: (event: {data: unknown}) => void | Promise<void>;
    close: () => void;
  } = {close: vi.fn<() => void>()};
  vi.stubGlobal("self", scope);
  vi.stubGlobal("postMessage", send);
  const deliver = async (data: unknown): Promise<void> => {
    if (!scope.onmessage) {
      throw Error("Worker has no message handler");
    }
    await scope.onmessage({data});
  };
  return {send, deliver, close: scope.close};
};

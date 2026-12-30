import {required} from "../required.ts";
import {it, expect} from "vitest";
import {dwell, signal, fixture} from "./search.fixture";

it.each(["one", "two"] as const)(
  "confirms %s repeatable signal(s) with irregular observed trials and offset retunes",
  async (mode) => {
    const {search, positions} = fixture(mode);
    await search.baseline();
    expect(search.state.stage).toBe("ready");
    await search.discover();
    expect(search.state.candidates).toHaveLength(mode === "one" ? 1 : 2);
    await search.confirm();
    expect(search.state.stage).toBe("results");
    for (const c of search.state.candidates) {
      expect(c.confirmed).toBe(true);
      expect(c.triggerHits).toBe(5);
      expect(c.idleHits).toBe(0);
      expect(c.stableFrequency).toBe(true);
    }
    expect(new Set(positions).size).toBeGreaterThan(search.windows.length);
  }
);

it("reports an inconclusive search when activity does not follow prompts", async () => {
  const {search} = fixture("unrelated");
  await search.baseline();
  await search.discover();
  await search.confirm();
  expect(search.state.candidates.every((c) => !c.confirmed)).toBe(true);
  expect(search.state.prompt).toMatch(/No repeatable/);
  await search.discover();
  expect(search.state.stage).toBe("shortlist");
});

it("restores on cancel during measurements and between stages, and ignores incomplete dwells", async () => {
  const f = fixture();
  f.port.measure = (_, __, ___, signal) =>
    new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(Error("aborted")), {
        once: true
      })
    );
  const running = f.search.baseline();
  await f.search.cancel();
  await running;
  expect(f.restore).toHaveBeenCalledOnce();
  expect(f.search.evidence.baseline.size).toBe(0);
  expect(f.search.state.stage).toBe("canceled");
  const next = fixture();
  await next.search.baseline();
  await next.search.cancel();
  expect(next.restore).toHaveBeenCalledOnce();
});

it("handles a disconnect without presenting a successful restore", async () => {
  const f = fixture();
  f.port.measure = async () => {
    throw Error("USB disconnected");
  };
  f.restore.mockRejectedValueOnce(Error("gone"));
  await f.search.baseline();
  expect(f.search.state.stage).toBe("error");
  expect(f.search.state.detail).toMatch(/Receiver unavailable/);
});

it("reports no changed activity when only persistent background is observed", async () => {
  const f = fixture();
  f.port.measure = async (s, _, __, signalAbort, settled) => {
    signalAbort.throwIfAborted();
    settled();
    return signal(dwell(s.center), 434400000, 400);
  };
  await f.search.baseline();
  await f.search.discover();
  expect(f.search.state.stage).toBe("results");
  expect(f.search.state.candidates).toEqual([]);
  expect(f.search.state.detail).toMatch(/did not find/);
});

it.each(["discovery", "confirmation"] as const)(
  "cancels during %s without counting an incomplete interval",
  async (stage) => {
    const f = fixture();
    await f.search.baseline();
    if (stage === "confirmation") {
      await f.search.discover();
    }
    f.port.measure = (_, __, ___, signal) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(Error("aborted")), {
          once: true
        })
      );
    const op = stage === "discovery" ? f.search.discover() : f.search.confirm();
    await f.search.cancel();
    await op;
    expect(f.restore).toHaveBeenCalledOnce();
    expect(f.search.state.stage).toBe("canceled");
    expect(f.search.state.completed).toBe(0);
    expect(
      f.search.state.candidates.every(
        (c) => c.triggerTrials === 0 && c.idleTrials === 0
      )
    ).toBe(true);
  }
);

it("includes quick trigger responses, gives idle reaction grace, and never confirms a skipped candidate", async () => {
  const f = fixture();
  await f.search.baseline();
  await f.search.discover();
  const measure = f.port.measure;
  const reactions: {prompt: string; seconds: number; reaction: number}[] = [];
  f.port.measure = async (...args) => {
    const d = await measure(...args);
    reactions.push({
      prompt: f.search.state.prompt,
      seconds: args[2],
      reaction: args[5]
    });
    if (reactions.length === 2) {
      f.search.skipCandidate();
    }
    return d;
  };
  await f.search.confirm();
  expect(required(reactions[0]).prompt).toBe("Trigger the signal now");
  expect(required(reactions[0]).reaction).toBe(0);
  expect(required(reactions[0]).seconds).toBeGreaterThanOrEqual(3);
  expect(required(reactions[1]).reaction).toBe(1.2);
  expect(required(f.search.state.candidates[0]).confirmed).toBe(false);
  expect(required(f.search.state.candidates[0]).triggerTrials).toBe(1);
});

import {expect, it} from "vitest";
import {initCore, createChannelizer} from "./channelizer";
import "../test/decoder";
import {defaults} from "../model";

it("keeps the decimator phase through unequal USB reads", async () => {
  await initCore();
  const front = createChannelizer({...defaults, decoder: "am"});
  try {
    const a = front.process(new Uint8Array(1118));
    const b = front.process(new Uint8Array(882));
    expect(a.length + b.length).toBe(200);
  } finally {
    front.free();
  }
});

import {readFile} from "node:fs/promises";
import {beforeEach, afterEach, vi} from "vitest";
import {defaults, type Settings} from "../model";
import {testSettings} from "../test-settings";
import type {DecoderEvent} from "../types";
import {createDecoder} from "../dsp/plugins";
import {createTestSource} from "../dsp/test-source";

// Serve the same locally built WASM files used by the app. Keep the production
// loader, channel filter, synthetic transmitter and decoder in the test path.
beforeEach(() => {
  const fetchWasm = async (input: RequestInfo | URL): Promise<Response> => {
    const name = new URL(
      input instanceof Request ? input.url : input,
      "http://localhost"
    ).pathname
      .split("/")
      .at(-1);
    if (!name || !/^[a-z0-9_]+\.wasm$/.test(name)) {
      throw Error("Unexpected decoder asset " + name);
    }
    let folder = "wasm";
    if (name === "dmr.wasm") {
      folder = "dmr";
    } else if (!name.endsWith("_bg.wasm")) {
      folder = "wasm-" + name.slice(0, -5);
    }
    const file = new URL("../" + folder + "/" + name, import.meta.url);
    return new Response(new Uint8Array(await readFile(file)), {
      headers: {"Content-Type": "application/wasm"}
    });
  };
  vi.stubGlobal("fetch", fetchWasm);
});
afterEach(() => vi.unstubAllGlobals());

export const decodeExample = async (
  decoder: Settings["decoder"],
  blocks: number
): Promise<DecoderEvent[]> => {
  const settings = testSettings({...defaults, decoder, acceleration: "cpu"});
  const source = await createTestSource(decoder);
  const plugin = await createDecoder(
    settings,
    {defaultListen: true, rules: []},
    null
  );
  if (!plugin) {
    throw Error("Decoder not loaded");
  }
  const events: DecoderEvent[] = [];
  try {
    for (let i = 0; i < blocks; i++) {
      const iq = source.process(settings.center);
      events.push(...plugin.process(iq, i * 65536));
    }
    events.push(...(plugin.finish?.() ?? []));
    return events;
  } finally {
    plugin.dispose();
  }
};

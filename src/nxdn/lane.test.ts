import {expect, it} from "vitest";
import {validFrame} from "./lane";

it("checks the receiver's voice boundaries and requires explicit clear signaling", () => {
  const header = {
    source: 100,
    target: 41,
    group: true,
    emergency: false,
    private: false,
    unsupported: false
  };
  const frame = {
    at: 3840,
    ran: 0,
    serial: 1,
    facch: 1,
    errors: 0,
    offset: 1920,
    header,
    voice: Array.from({length: 18}, () => 100)
  };
  expect(validFrame(frame)).toBe(true);
  expect(validFrame({...frame, header: null, voice: [], offset: 0})).toBe(true);
  for (const invalid of [
    {ran: 64},
    {header: null},
    {header: {...header, private: true}},
    {header: {...header, unsupported: true}},
    {errors: 1},
    {at: -5},
    {voice: [...frame.voice, ...frame.voice]},
    {offset: 1},
    {voice: frame.voice.map(() => 256)}
  ]) {
    expect(validFrame({...frame, ...invalid})).toBe(false);
  }
});

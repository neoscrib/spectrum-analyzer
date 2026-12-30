import {describe, expect, it} from "vitest";
import {defaults, decoders} from "../model";
import {sourceDefaults} from "../sources/model";
import {noteSettings, tuningLinks, tuningText} from "./tuning";

const rtl = sourceDefaults("rtl");

describe("Operator's Notes frequency links", () => {
  it("recognizes explicit units, aliases and per-link overrides with Hz precision", () => {
    const links = tuningLinks(
      "TG 24194 · 461.15 MHz (dmr), 162425kHz NFM; 433920000 Hz rtl_433, 1.09GHz (ADS-B), 853.08125 MHz"
    );
    expect(links.map(({hz, decoder}) => [hz, decoder])).toEqual([
      [461150000, "dmr"],
      [162425000, "nfm"],
      [433920000, "rtl433"],
      [1090000000, "adsb"],
      [853081250, undefined]
    ]);
    expect(
      tuningLinks(
        "TG123MHz 461.15 -5 MHz 2.3.4MHz 0 Hz 0.01 Hz 2kHzx 123,123 Hz"
      )
    ).toEqual([]);
  });
  it("consumes only recognized decoder labels after a frequency", () => {
    const text =
      "100 MHz (WFM) 150 MHz outside 433.92 MHz (sensor) 900 MHz ADS-B";
    expect(
      tuningLinks(text).map(({start, end}) => text.slice(start, end))
    ).toEqual(["100 MHz (WFM)", "150 MHz", "433.92 MHz", "900 MHz ADS-B"]);
  });
  it("round trips every decoder's inserted mode with spectrum-only center handling", () => {
    for (const {id} of decoders) {
      const s = {...defaults, decoder: id, channel: 853081250};
      expect(tuningLinks(tuningText(s))).toMatchObject([
        {hz: id === "none" ? s.center : s.channel, decoder: id}
      ]);
    }
  });
  it("keeps the current channel width and center in view, repositions outside the view and uses mode defaults on a switch", () => {
    const s = {...defaults, bandwidth: 180000};
    expect(noteSettings(s, {hz: 100500000}, rtl)).toMatchObject({
      decoder: "wfm",
      center: s.center,
      bandwidth: 180000
    });
    const next = noteSettings(
      {...s, span: 25000},
      {hz: 461150000, decoder: "dmr"},
      rtl
    );
    expect(next).toMatchObject({
      channel: 461150000,
      decoder: "dmr",
      bandwidth: 12500,
      gain: s.gain
    });
    expect(Math.abs(next.center - next.channel)).toBeLessThan(next.span / 2);
    expect(
      noteSettings(s, {decoder: "none", hz: 433920000}, rtl)
    ).toMatchObject({channel: 433920000, center: 433920000});
    expect(noteSettings(s, {decoder: "p25", hz: 853081250}, rtl).channel).toBe(
      853081250
    );
  });
  it("selects matching fixed channels and preserves alternate GPS settings", () => {
    const s = noteSettings(defaults, {hz: 1227600000, decoder: "gps"}, rtl);
    expect(s.gps.signal).toBe("l2c");
    expect(noteSettings(s, {hz: 1575420000}, rtl).gps).toEqual(defaults.gps);
    expect(noteSettings(s, {hz: 161975000, decoder: "ais"}, rtl)).toMatchObject(
      {ais: {channels: "A"}, bandwidth: 25000}
    );
    expect(noteSettings(s, {hz: 162000000, decoder: "ais"}, rtl)).toMatchObject(
      {ais: {channels: "both"}, bandwidth: 75000}
    );
    for (const decoder of ["ais", "adsb", "gps", "goes"] as const) {
      expect(() =>
        noteSettings(defaults, {hz: 433920000, decoder}, rtl)
      ).toThrow(/requires .*MHz/i);
    }
  });
  it("respects tuning limits, capture rates and locked or narrow network receivers", () => {
    const shared = {
      ...rtl,
      canControl: false,
      minHz: defaults.center,
      maxHz: defaults.center
    };
    expect(
      noteSettings(
        {...defaults, span: 25000},
        {hz: 100500000, decoder: "nfm"},
        shared
      )
    ).toMatchObject({
      center: defaults.center,
      channel: 100500000,
      span: defaults.sampleRate
    });
    expect(() => noteSettings(defaults, {hz: 7200000}, rtl)).toThrow(
      /tuning range/
    );
    expect(() =>
      noteSettings(defaults, {hz: 461150000, decoder: "dmr"}, shared)
    ).toThrow(/server/);
    expect(() =>
      noteSettings(
        {...defaults, sampleRate: 6000000},
        {hz: 461150000, decoder: "dmr"},
        {
          ...sourceDefaults("hackrf"),
          sampleRate: 6000000,
          nativeRate: 6000000
        }
      )
    ).toThrow(/2.4 MSPS/);
    const next = noteSettings(
      defaults,
      {hz: 100500000, decoder: "am"},
      {...rtl, nativeRate: 120000}
    );
    expect(
      Math.abs(next.center - next.channel) + next.bandwidth / 2
    ).toBeLessThanOrEqual(60000);
  });
});

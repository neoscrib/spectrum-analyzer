import {required} from "../required.ts";
import {it, expect, vi} from "vitest";
import {DOMParser} from "@xmldom/xmldom";

import {policyBitmap} from "./model";
import {newSite} from "./profiles";
import {parseSdrtrunk, exportSdrtrunk} from "./xml";
import {rule} from "./p25.fixture";

vi.stubGlobal("DOMParser", DOMParser);

it("rejects unsafe/malformed XML and marks unsupported channels", () => {
  expect(() => parseSdrtrunk('<!DOCTYPE a><playlist version="4"/>')).toThrow(
    /DTDs/i
  );
  expect(() => parseSdrtrunk('<playlist version="99"/>')).toThrow(
    /SDRTrunk version/i
  );
  expect(() =>
    policyBitmap({defaultListen: true, rules: [rule(65536)]})
  ).toThrow(/talkgroup rule/i);
  const xml = exportSdrtrunk({...newSite(853075000), rules: []}, 853075000);
  expect(
    required(
      parseSdrtrunk(xml.replace('modulation="C4FM"', 'modulation="CQPSK"'))
        .sites[0]
    ).supported
  ).toBe(false);
  expect(
    required(
      parseSdrtrunk(
        xml.replace("decodeConfigP25Phase1", "decodeConfigP25Phase2")
      ).sites[0]
    ).supported
  ).toBe(false);
});

for (const defaultListen of [true, false]) {
  it(`round-trips all IDs with default listen=${defaultListen}, escaping names and normalizing overlaps`, () => {
    const config = {
      ...newSite(853075000),
      siteName: 'Site & "test"',
      defaultListen,
      rules: [
        rule(1, false, 65535),
        rule(100, true, 500),
        rule(200, false),
        rule(65535, true)
      ]
    };
    const xml = exportSdrtrunk(config, 853075000, [600]);
    expect(xml).toContain("&amp;");
    expect(xml).toContain('priority="-1"');
    const parsed = parseSdrtrunk(xml);
    const site = required(parsed.sites[0]);
    expect(site).toMatchObject({
      name: config.siteName,
      supported: true,
      frequencies: config.controls
    });
    const rules = required(parsed.lists[site.aliasList]);
    expect(policyBitmap({defaultListen: !defaultListen, rules})).toEqual(
      policyBitmap(config)
    );
    const coverage = new Uint8Array(65536);
    for (const r of rules) {
      const end = (r.max ?? r.id) + 1;
      expect(coverage.subarray(r.id, end).every((n) => n === 0)).toBe(true);
      coverage.fill(1, r.id, end);
    }
    expect(coverage.slice(1).every((n) => n === 1)).toBe(true);
    expect(rules.find((r) => r.id === 200)?.name).toBe(
      required(config.rules[2]).name
    );
  });
}

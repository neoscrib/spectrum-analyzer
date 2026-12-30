import {expect, it} from "vitest";
import {SiteSurvey} from "./discovery";
import {rest, traffic, group, beacon, call, result} from "./discovery.fixture";

it("uses both arrival orders, counts a call once and derives the RF mapping from logical slots", () => {
  const rx = new SiteSurvey();
  rx.receive(beacon(1), rest);
  for (let n = 0; n < 10; n++) {
    rx.receive(call(1 + n * 0.06), traffic);
    rx.receive(beacon(1.02 + n * 0.06), rest);
  }
  expect(result(rx)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        hz: traffic,
        color: 3,
        number: 4,
        matches: 1,
        confidence: "Medium",
        lastGroup: 42,
        lastLSN: 7
      }),
      expect.objectContaining({
        hz: rest,
        color: 3,
        number: 1,
        matches: 0,
        confidence: "Low",
        corroborated: 10
      })
    ])
  );
  rx.receive(call(5, 2), traffic);
  rx.receive(beacon(5.1), rest);
  expect(result(rx).find((x) => x.hz === traffic)).toMatchObject({
    number: 4,
    matches: 2,
    confidence: "High"
  });
});

it("doesn't promote grants, headers, idle reports, or a nearby site's unrelated traffic into confirmed calls", () => {
  const rx = new SiteSurvey();
  rx.receive(beacon(0, false, 5), rest);
  expect(result(rx)).toEqual([]);
  rx.receive(beacon(0.2, false, 5), rest);
  rx.receive(call(1), traffic);
  expect(result(rx)).toMatchObject([{number: 3, hz: rest, confidence: "Low"}]);
  for (const event of [
    {...call(1), State: "rejected"},
    {...call(1), Color: 2},
    {...call(1), Slot: 0},
    {...call(1), Slot: 2},
    {...call(1), Burst: "Voice LC Header"},
    call(2.1),
    {...call(1), Control: {...call(1).Control!, Rest: 5}},
    {...call(1), Voice: {...call(1).Voice!, Group: false}},
    {...call(1), Voice: {...call(1).Voice!, End: true}}
  ]) {
    const mismatch = new SiteSurvey();
    mismatch.receive(beacon(1), rest);
    mismatch.receive(event, traffic);
    expect(result(mismatch)).toEqual([]);
  }
});

it("requires an unambiguous group assignment and flags contradictory sites and carriers", () => {
  for (const activity of [
    [group, {...group, LSN: 9}],
    [{...group, Group: false}],
    [{...group, Target: 7}]
  ]) {
    const rx = new SiteSurvey();
    const b = beacon(1);
    b.Control!.Activity = activity;
    rx.receive(b, rest);
    rx.receive(call(1.1), traffic);
    expect(result(rx)).toEqual([]);
  }
  const rx = new SiteSurvey();
  rx.receive(beacon(1), rest);
  rx.receive(call(1.1), traffic);
  rx.receive(call(1.2), traffic + 50000);
  expect(result(rx).map((r) => r.confidence)).toEqual(["Conflict", "Conflict"]);
  const other = new SiteSurvey();
  for (const Site of [1, 2]) {
    other.receive({...beacon(1), Control: {...beacon(1).Control!, Site}}, rest);
  }
  other.receive(call(1.2), traffic);
  expect(result(other)).toMatchObject([{confidence: "Conflict"}]);
});

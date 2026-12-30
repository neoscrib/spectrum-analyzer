import {required} from "../required.ts";
import {it, expect} from "vitest";
import {matchesLocation} from "./parse";
import {SameHistory, matchesFilters} from "./history";
import {TEST_HEADER} from "./fixtures";
import {reference, batch} from "./same.fixture";

it("coalesces repetitions, distinguishes agreement/recovery and terminates the latest stream message", () => {
  const history = new SameHistory();
  for (let n = 0; n < 3; n++) {
    history.ingest(
      batch({kind: "burst", raw: TEST_HEADER, bytes: [], seconds: n * 2}),
      reference
    );
  }
  history.ingest(
    batch({
      kind: "message",
      raw: TEST_HEADER,
      voted: TEST_HEADER.length,
      errors: 0,
      seconds: 7
    }),
    reference
  );
  expect(history.records).toHaveLength(1);
  expect(required(history.records[0]).observations).toBe(3);
  expect(required(history.records[0]).verification).toBe("agreed");
  history.ingest(
    batch(
      {kind: "burst", raw: "NNNNfff", bytes: [], seconds: 10},
      {kind: "message", raw: "NNNN", voted: 0, errors: 0, seconds: 11}
    ),
    reference
  );
  expect(history.records).toHaveLength(2);
  expect(history.records.find((r) => r.header)?.ended).toBe(
    reference.toISOString()
  );
  const recovered = new SameHistory();
  for (const [n, c] of ["X", "Y", "Z"].entries()) {
    recovered.ingest(
      batch({
        kind: "burst",
        raw: TEST_HEADER.replace("027065", `0270${c}5`),
        bytes: [],
        seconds: n * 2
      }),
      reference
    );
  }
  recovered.ingest(
    batch({
      kind: "message",
      raw: TEST_HEADER,
      voted: 3,
      errors: 3,
      seconds: 7
    }),
    reference
  );
  expect(recovered.records).toHaveLength(1);
  expect(required(recovered.records[0]).verification).toBe("recovered");
  expect(required(recovered.records[0]).raw).toHaveLength(3);
});

it("preserves distinct consecutive alerts, retransmissions and bounded history", () => {
  const history = new SameHistory();
  history.ingest(
    batch({kind: "burst", raw: TEST_HEADER, bytes: [], seconds: 0}),
    reference
  );
  history.ingest(
    batch({kind: "burst", raw: TEST_HEADER, bytes: [], seconds: 40}),
    new Date(reference.getTime() + 40000)
  );
  expect(required(history.records[0]).retransmissions).toBe(1);
  history.ingest(
    batch({
      kind: "burst",
      raw: TEST_HEADER.replace("RWT", "TOR"),
      bytes: [],
      seconds: 41
    }),
    reference
  );
  expect(history.records).toHaveLength(2);
  for (let n = 0; n < 400; n++) {
    history.ingest(
      batch({kind: "rejected", reason: String(n), seconds: n}),
      reference
    );
  }
  expect(history.records).toHaveLength(200);
});

it("filters geographic/event matches without changing retained raw records", () => {
  expect(matchesLocation("027000", "027065")).toBe(true);
  expect(matchesLocation("000000", "027065")).toBe(true);
  expect(matchesLocation("127065", "027065")).toBe(true);
  expect(matchesLocation("127065", "227065")).toBe(false);
  const history = new SameHistory();
  history.ingest(
    batch({kind: "burst", raw: TEST_HEADER, bytes: [], seconds: 0}),
    reference
  );
  expect(
    matchesFilters(required(history.records[0]), ["027065"], ["RWT"])
  ).toBe(true);
  expect(matchesFilters(required(history.records[0]), ["027001"], [])).toBe(
    false
  );
  expect(required(history.records[0]).raw[0]).toBe(TEST_HEADER);
});

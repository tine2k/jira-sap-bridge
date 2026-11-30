import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assignmentOf,
  buildEntryPayload,
  buildSubmitPayload,
  DATA_FIELD_PROPERTIES,
  ENTRY_PROPERTIES,
} from "../src/sap/entry.ts";

test("builds the entry payload for a known configuration", () => {
  const payload = buildEntryPayload({
    employeeId: "4711",
    entryDate: "2026-11-24",
    entryHours: "7.5",
    profile: "S4H_EXT",
    note: "probe",
    assignment: {},
  });
  assert.deepEqual(payload, {
    TimeEntryOperation: "C",
    DataEntryProfile: "S4H_EXT",
    Pernr: "4711",
    WorkDate: "2026-11-24T00:00:00",
    TimeEntryDataFields: {
      BEMOT: "",
      CATSHOURS: "7.5",
      LTXA1: "probe",
      WTART: "REM",
      OVERTIMECAT: "",
    },
    ReleaseTimeEntry: " ",
  });
});

test("reflects alternate configuration values", () => {
  const payload = buildEntryPayload({
    employeeId: "9999",
    entryDate: "2026-01-02",
    entryHours: "1.25",
    profile: "S4H_EXT",
    note: "probe",
    assignment: {},
  });
  assert.equal(payload[ENTRY_PROPERTIES.employeeId], "9999");
  assert.equal(payload[ENTRY_PROPERTIES.entryDate], "2026-01-02T00:00:00");
  assert.equal(
    (payload[ENTRY_PROPERTIES.dataFields] as Record<string, unknown>)[DATA_FIELD_PROPERTIES.hours],
    "1.25",
  );
});

test("builds a daily import payload from aggregated day values", () => {
  const payload = buildEntryPayload({
    employeeId: "4711",
    entryDate: "2026-11-03",
    entryHours: "6.5",
    profile: "S4H_EXT",
    note: "ABC-1: review, fix; ABC-2: test",
    assignment: { POSID: "P1" },
  });

  assert.equal(payload[ENTRY_PROPERTIES.entryDate], "2026-11-03T00:00:00");
  const fields = payload[ENTRY_PROPERTIES.dataFields] as Record<string, unknown>;
  assert.equal(fields[DATA_FIELD_PROPERTIES.hours], "6.5");
  assert.equal(fields[DATA_FIELD_PROPERTIES.note], "ABC-1: review, fix; ABC-2: test");
  assert.equal(fields.POSID, "P1");
});

test("merges accounting assignment fields", () => {
  const payload = buildEntryPayload({
    employeeId: "4711",
    entryDate: "2026-11-24",
    entryHours: "7.5",
    profile: "S4H_EXT",
    note: "probe",
    assignment: { POSID: "AT0110012000001.1.10", SEBELN: "4500000216" },
  });
  const fields = payload[ENTRY_PROPERTIES.dataFields] as Record<string, unknown>;
  assert.equal(fields.POSID, "AT0110012000001.1.10");
  assert.equal(fields.SEBELN, "4500000216");
});

test("keeps only the non-empty assignment fields", () => {
  assert.deepEqual(
    assignmentOf({
      SEBELP: "00035",
      SEBELN: " 4500000216 ",
      RPROJ: "00026297",
      POSID: "",
      KOKRS: "A000",
    }),
    { SEBELP: "00035", SEBELN: "4500000216", RPROJ: "00026297" },
  );
  assert.deepEqual(assignmentOf({}), {});
  assert.deepEqual(assignmentOf(undefined), {});
});

test("builds a minimal submit payload for an existing entry", () => {
  const payload = buildSubmitPayload({
    counter: "000000924130",
    employeeId: "4711",
    entryDate: "2026-11-24",
    profile: "S4H_EXT",
  });

  assert.deepEqual(payload, {
    TimeEntryOperation: "U",
    DataEntryProfile: "S4H_EXT",
    Pernr: "4711",
    WorkDate: "2026-11-24T00:00:00",
    Counter: "000000924130",
    ReleaseTimeEntry: "X",
  });
  assert.equal("TimeEntryDataFields" in payload, false);
  assert.equal("Status" in payload, false);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import type { DayEntry } from "../src/jira/aggregate.ts";
import {
  InvalidDayError,
  applyPlan,
  planApply,
  reconcileMonth,
  renderApply,
  renderReconciliation,
  semiDryPlan,
  totalHoursOf,
} from "../src/import/apply.ts";
import type { SapMonthSession } from "../src/import/sap-compare.ts";
import { SapRequestError } from "../src/sap/client.ts";

const RANGE = { year: 2026, month: 11, from: "2026-11-02", to: "2026-11-02" };

function day(date: string, hours: string, minutes = Math.round(Number(hours) * 60)): DayEntry {
  return {
    date,
    minutes,
    hours,
    entryCount: 1,
    items: [],
    note: `full ${date}`,
    sapNote: `note ${date}`,
  };
}

const ASSIGNMENT = { POSID: "P1" };

function session(addEntry: (payload: Record<string, unknown>) => Promise<unknown>): SapMonthSession {
  return {
    client: { addEntry } as unknown as SapMonthSession["client"],
    employeeId: "4711",
    profile: "S4H_EXT",
  };
}

test("plans every day when SAP holds nothing", () => {
  const plan = planApply([day("2026-11-02", "7"), day("2026-11-03", "8")], []);
  assert.deepEqual(plan.writes.map((entry) => entry.date), ["2026-11-02", "2026-11-03"]);
  assert.deepEqual(plan.skipped, []);
  assert.deepEqual(plan.invalid, []);
});

test("skips days that already have a SAP entry", () => {
  const plan = planApply(
    [day("2026-11-02", "7"), day("2026-11-03", "8")],
    ["2026-11-03"],
  );
  assert.deepEqual(plan.writes.map((entry) => entry.date), ["2026-11-02"]);
  assert.deepEqual(plan.skipped.map((entry) => entry.date), ["2026-11-03"]);
});

test("writes nothing when every day is already recorded", () => {
  const plan = planApply(
    [day("2026-11-02", "7"), day("2026-11-03", "8")],
    ["2026-11-02", "2026-11-03"],
  );
  assert.deepEqual(plan.writes, []);
  assert.equal(plan.skipped.length, 2);
});

test("accepts exactly 24 h and rejects more", () => {
  const accepted = planApply([day("2026-11-02", "24")], []);
  assert.deepEqual(accepted.writes.map((entry) => entry.date), ["2026-11-02"]);

  const rejected = planApply([day("2026-11-02", "25")], []);
  assert.deepEqual(rejected.invalid.map((entry) => entry.date), ["2026-11-02"]);
});

test("limits a semi-dry plan to the first writable day", () => {
  const plan = planApply(
    [day("2026-11-02", "7"), day("2026-11-03", "8"), day("2026-11-04", "4")],
    ["2026-11-04"],
  );

  const semi = semiDryPlan(plan);

  assert.deepEqual(semi.plan.writes.map((entry) => entry.date), ["2026-11-02"]);
  assert.deepEqual(semi.remaining.map((entry) => entry.date), ["2026-11-03"]);
  assert.deepEqual(semi.plan.skipped.map((entry) => entry.date), ["2026-11-04"]);
  assert.deepEqual(semi.plan.invalid, []);
});

test("semi-dry plan preserves invalid days", () => {
  const plan = planApply([day("2026-11-02", "25"), day("2026-11-03", "8")], []);

  const semi = semiDryPlan(plan);

  assert.deepEqual(semi.plan.invalid.map((entry) => entry.date), ["2026-11-02"]);
  assert.deepEqual(semi.plan.writes.map((entry) => entry.date), ["2026-11-03"]);
  assert.deepEqual(semi.remaining, []);
});

test("semi-dry plan writes nothing when every day is recorded", () => {
  const plan = planApply([day("2026-11-02", "7")], ["2026-11-02"]);

  const semi = semiDryPlan(plan);

  assert.deepEqual(semi.plan.writes, []);
  assert.deepEqual(semi.remaining, []);
  assert.deepEqual(semi.plan.skipped.map((entry) => entry.date), ["2026-11-02"]);
});

test("creates one entry per writable day with the configured settings", async () => {
  const payloads: Record<string, unknown>[] = [];
  const plan = planApply(
    [day("2026-11-02", "7"), day("2026-11-03", "8")],
    ["2026-11-04"],
  );

  const result = await applyPlan(
    session(async (payload) => {
      payloads.push(payload);
      return { status: 201, data: {} };
    }),
    plan,
    ASSIGNMENT,
  );

  assert.equal(payloads.length, 2);
  assert.equal(payloads[0]?.WorkDate, "2026-11-02T00:00:00");
  assert.equal(payloads[1]?.WorkDate, "2026-11-03T00:00:00");
  const firstFields = payloads[0]?.TimeEntryDataFields as Record<string, unknown>;
  assert.equal(firstFields.CATSHOURS, "7");
  assert.equal(firstFields.LTXA1, "note 2026-11-02");
  assert.equal(firstFields.POSID, "P1");
  assert.equal(payloads[0]?.DataEntryProfile, "S4H_EXT");
  assert.deepEqual(result.created.map((entry) => entry.date), ["2026-11-02", "2026-11-03"]);
  assert.equal(result.createdHours, "15");
  assert.equal(result.skipped.length, 0);
  assert.equal(result.error, undefined);
});

test("stops at the first rejected entry and reports what was created", async () => {
  let calls = 0;
  const plan = planApply(
    [day("2026-11-02", "7"), day("2026-11-03", "8"), day("2026-11-04", "4")],
    [],
  );

  const result = await applyPlan(
    session(async () => {
      calls += 1;
      if (calls === 2) {
        throw new SapRequestError(500, "boom");
      }
      return { status: 201, data: {} };
    }),
    plan,
    ASSIGNMENT,
  );

  assert.equal(calls, 2);
  assert.deepEqual(result.created.map((entry) => entry.date), ["2026-11-02"]);
  assert.equal(result.createdHours, "7");
  assert.ok(result.error instanceof SapRequestError);
});

test("refuses to write when a day is above 24 h", async () => {
  let calls = 0;
  const plan = planApply([day("2026-11-02", "25")], []);

  await assert.rejects(
    () =>
      applyPlan(
        session(async () => {
          calls += 1;
          return { status: 201, data: {} };
        }),
        plan,
        ASSIGNMENT,
      ),
    InvalidDayError,
  );
  assert.equal(calls, 0);
});

test("reconciles a matching SAP total", async () => {
  const reconciliation = await reconcileMonth(
    {} as SapMonthSession,
    RANGE,
    { hours: "8", entries: 1 },
    { readEntries: async () => [{ Pernr: "4711", TimeEntryDataFields: { CATSHOURS: "8" } }] },
  );

  assert.deepEqual(reconciliation, {
    sapHours: "8",
    previewHours: "8",
    difference: "0",
    matches: true,
  });
});

test("reconciles a shortfall and an overage", async () => {
  const shortfall = await reconcileMonth(
    {} as SapMonthSession,
    RANGE,
    { hours: "8", entries: 1 },
    { readEntries: async () => [{ Pernr: "4711", TimeEntryDataFields: { CATSHOURS: "4" } }] },
  );
  assert.equal(shortfall.difference, "-4");
  assert.equal(shortfall.matches, false);

  const overage = await reconcileMonth(
    {} as SapMonthSession,
    RANGE,
    { hours: "8", entries: 1 },
    { readEntries: async () => [{ Pernr: "4711", TimeEntryDataFields: { CATSHOURS: "9" } }] },
  );
  assert.equal(overage.difference, "1");
  assert.equal(overage.matches, false);
});

test("reports a rejected reconciliation read", async () => {
  await assert.rejects(
    () =>
      reconcileMonth(
        {} as SapMonthSession,
        RANGE,
        { hours: "8", entries: 1 },
        {
          readEntries: async () => {
            throw new SapRequestError(500, "boom");
          },
        },
      ),
    SapRequestError,
  );
});

test("renders an applied block with created and skipped days", () => {
  const text = renderApply(
    {
      action: "apply",
      entries: [day("2026-11-02", "7")],
      skipped: [day("2026-11-03", "2")],
      hours: "7",
    },
    { color: false },
  );

  assert.equal(
    text,
    [
      "Created 1 entry \u00B7 7 h",
      "  Mon 02 Nov \u00B7 7 h",
      "Skipped 1 day already recorded in SAP \u00B7 2 h",
      "  Tue 03 Nov \u00B7 2 h",
    ].join("\n"),
  );
});

test("renders a dry run without claiming a write", () => {
  const text = renderApply(
    {
      action: "dry-run",
      entries: [day("2026-11-02", "7"), day("2026-11-03", "8")],
      skipped: [],
      hours: totalHoursOf([day("2026-11-02", "7"), day("2026-11-03", "8")]),
    },
    { color: false },
  );

  assert.match(text, /^Dry run: nothing was written to SAP\./);
  assert.match(text, /Would create 2 entries \u00B7 15 h/);
});

test("renders a semi-dry run with the written day and the remaining days", () => {
  const text = renderApply(
    {
      action: "semi-dry-run",
      entries: [day("2026-11-02", "7")],
      skipped: [day("2026-11-03", "2")],
      remaining: [day("2026-11-04", "8")],
      hours: "7",
    },
    { color: false },
  );

  assert.equal(
    text,
    [
      "Semi-dry run: only the first day was written.",
      "Created 1 entry \u00B7 7 h",
      "  Mon 02 Nov \u00B7 7 h",
      "Skipped 1 day already recorded in SAP \u00B7 2 h",
      "  Tue 03 Nov \u00B7 2 h",
      "Not written 1 day \u00B7 8 h",
      "  Wed 04 Nov \u00B7 8 h",
    ].join("\n"),
  );
});

test("renders an all-skipped semi-dry run without claiming a write", () => {
  const text = renderApply(
    {
      action: "semi-dry-run",
      entries: [],
      skipped: [day("2026-11-02", "7")],
      remaining: [],
      hours: "0",
    },
    { color: false },
  );

  assert.equal(
    text,
    [
      "Semi-dry run: nothing was written to SAP.",
      "No entries to create.",
      "Skipped 1 day already recorded in SAP \u00B7 7 h",
      "  Mon 02 Nov \u00B7 7 h",
    ].join("\n"),
  );
});

test("renders an all-skipped apply", () => {
  const text = renderApply(
    {
      action: "apply",
      entries: [],
      skipped: [day("2026-11-02", "7")],
      hours: "0",
    },
    { color: false },
  );

  assert.equal(
    text,
    [
      "No entries to create.",
      "Skipped 1 day already recorded in SAP \u00B7 7 h",
      "  Mon 02 Nov \u00B7 7 h",
    ].join("\n"),
  );
});

test("renders matching and differing reconciliations", () => {
  assert.equal(
    renderReconciliation(
      { sapHours: "8", previewHours: "8", difference: "0", matches: true },
      { color: false },
    ),
    ["SAP total: 8 h", "Preview total: 8 h", "Totals match."].join("\n"),
  );

  assert.equal(
    renderReconciliation(
      { sapHours: "4", previewHours: "8", difference: "-4", matches: false },
      { color: false },
    ),
    [
      "SAP total: 4 h",
      "Preview total: 8 h",
      "Difference: -4 h",
      "Totals differ by 4 h.",
    ].join("\n"),
  );
});

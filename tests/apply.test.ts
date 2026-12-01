import assert from "node:assert/strict";
import { test } from "node:test";
import type { DayEntry } from "../src/jira/aggregate.ts";
import {
  InvalidDayError,
  applyPlan,
  mergeTargets,
  planApply,
  reconcileMonth,
  renderApply,
  renderReconciliation,
  renderSubmit,
  renderUnsubmitted,
  savedTargets,
  semiDryPlan,
  submitTargets,
  totalHoursOf,
  unsubmittedTargets,
} from "../src/import/apply.ts";
import type { SapMonthSession } from "../src/import/sap-compare.ts";
import { SapRequestError, type BatchOperationResult, type TimeEntry } from "../src/sap/client.ts";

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

function saved(counters: string[]): BatchOperationResult[] {
  return counters.map((counter) => ({
    status: 201,
    body: "",
    data: { d: { Counter: counter } },
  }));
}

function session(
  addEntries: (payloads: Record<string, unknown>[]) => Promise<BatchOperationResult[]>,
  options: {
    submitEntries?: (payloads: Record<string, unknown>[]) => Promise<BatchOperationResult[]>;
    readEntries?: (date: string) => Promise<TimeEntry[]>;
  } = {},
): SapMonthSession {
  return {
    client: {
      addEntries,
      submitEntries: options.submitEntries ?? (async () => []),
      readEntries: options.readEntries ?? (async () => []),
    } as unknown as SapMonthSession["client"],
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

test("saves one entry per writable day in one batch with the configured settings", async () => {
  const payloads: Record<string, unknown>[] = [];
  const plan = planApply(
    [day("2026-11-02", "7"), day("2026-11-03", "8")],
    ["2026-11-04"],
  );

  const result = await applyPlan(
    session(async (batch) => {
      payloads.push(...batch);
      return saved(["C1", "C2"]);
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
  assert.deepEqual(result.counters, { "2026-11-02": "C1", "2026-11-03": "C2" });
  assert.equal(result.createdHours, "15");
  assert.equal(result.skipped.length, 0);
  assert.equal(result.error, undefined);
});

test("saves nothing when the batch is rejected", async () => {
  let calls = 0;
  const plan = planApply(
    [day("2026-11-02", "7"), day("2026-11-03", "8"), day("2026-11-04", "4")],
    [],
  );

  const result = await applyPlan(
    session(async () => {
      calls += 1;
      throw new SapRequestError(500, "boom");
    }),
    plan,
    ASSIGNMENT,
  );

  assert.equal(calls, 1);
  assert.deepEqual(result.created, []);
  assert.deepEqual(result.counters, {});
  assert.equal(result.createdHours, "0");
  assert.ok(result.error instanceof SapRequestError);
});

test("re-reads a day when the batch omits its counter", async () => {
  const plan = planApply([day("2026-11-02", "7"), day("2026-11-03", "8")], []);
  const reads: string[] = [];

  const result = await applyPlan(
    session(async () => saved(["C1", ""]), {
      readEntries: async (date) => {
        reads.push(date);
        return date === "2026-11-03" ? [{ Counter: "C2", Status: "10" }] : [];
      },
    }),
    plan,
    ASSIGNMENT,
  );

  assert.deepEqual(reads, ["2026-11-03"]);
  assert.deepEqual(result.counters, { "2026-11-02": "C1", "2026-11-03": "C2" });
  assert.deepEqual(result.withoutCounter, []);
});

test("reads a counter nested under results", async () => {
  const plan = planApply([day("2026-11-02", "7")], []);
  let reads = 0;

  const result = await applyPlan(
    session(
      async () => [{ status: 201, body: "", data: { d: { results: [{ Counter: "C9" }] } } }],
      {
        readEntries: async () => {
          reads += 1;
          return [];
        },
      },
    ),
    plan,
    ASSIGNMENT,
  );

  assert.equal(reads, 0);
  assert.deepEqual(result.counters, { "2026-11-02": "C9" });
  assert.deepEqual(result.withoutCounter, []);
});

test("reports a saved day that never resolves a counter", async () => {
  const plan = planApply([day("2026-11-02", "7"), day("2026-11-03", "9")], []);

  const result = await applyPlan(
    session(async () => saved(["C1", ""]), { readEntries: async () => [] }),
    plan,
    ASSIGNMENT,
  );

  assert.deepEqual(result.created.map((entry) => entry.date), ["2026-11-02", "2026-11-03"]);
  assert.deepEqual(result.counters, { "2026-11-02": "C1" });
  assert.deepEqual(result.withoutCounter.map((entry) => entry.date), ["2026-11-03"]);
});

test("refuses to save when a day is above 24 h", async () => {
  let calls = 0;
  const plan = planApply([day("2026-11-02", "25")], []);

  await assert.rejects(
    () =>
      applyPlan(
        session(async () => {
          calls += 1;
          return [];
        }),
        plan,
        ASSIGNMENT,
      ),
    InvalidDayError,
  );
  assert.equal(calls, 0);
});

test("sends nothing when the plan has no writable day", async () => {
  let calls = 0;
  const result = await applyPlan(
    session(async () => {
      calls += 1;
      return [];
    }),
    planApply([day("2026-11-02", "7")], ["2026-11-02"]),
    ASSIGNMENT,
  );

  assert.equal(calls, 0);
  assert.deepEqual(result.created, []);
  assert.deepEqual(result.counters, {});
  assert.equal(result.createdHours, "0");
});

test("builds submit targets only from status-10 entries with a counter", () => {
  const targets = unsubmittedTargets(
    new Map([
      [
        "2026-11-02",
        [
          { Counter: "C1", Status: "10", TimeEntryDataFields: { CATSHOURS: "7.5" } },
          { Counter: "C2", Status: "20", TimeEntryDataFields: { CATSHOURS: "8" } },
          { Counter: "C3", Status: "30", TimeEntryDataFields: { CATSHOURS: "8" } },
          { Status: "10", TimeEntryDataFields: { CATSHOURS: "1" } },
        ],
      ],
      ["2026-11-03", [{ Counter: "C4", Status: "40", TimeEntryDataFields: { CATSHOURS: "4" } }]],
    ]),
  );

  assert.deepEqual(targets, [
    {
      counter: "C1",
      date: "2026-11-02",
      hours: "7.5",
      minutes: 450,
      source: "existing",
    },
  ]);
});

test("builds saved targets and merges them without duplicate counters", () => {
  const savedList = savedTargets(
    [day("2026-11-02", "7"), day("2026-11-03", "8")],
    { "2026-11-02": "C1", "2026-11-03": "C2" },
  );

  assert.deepEqual(savedList.map((target) => target.counter), ["C1", "C2"]);
  assert.equal(savedList[0]?.source, "saved");

  const existing = [
    { counter: "C1", date: "2026-11-02", hours: "7", minutes: 420, source: "existing" as const },
    { counter: "C3", date: "2026-11-04", hours: "8", minutes: 480, source: "existing" as const },
  ];
  const merged = mergeTargets(savedList, existing);

  assert.deepEqual(merged.map((target) => target.counter), ["C1", "C2", "C3"]);
  assert.equal(merged[0]?.source, "saved");
});

test("submits every target in one minimal update batch", async () => {
  const payloads: Record<string, unknown>[] = [];
  const targets = [
    { counter: "C1", date: "2026-11-02", hours: "7", minutes: 420, source: "saved" as const },
    { counter: "C2", date: "2026-11-03", hours: "8", minutes: 480, source: "existing" as const },
  ];

  const result = await submitTargets(
    session(async () => [], {
      submitEntries: async (batch) => {
        payloads.push(...batch);
        return [];
      },
    }),
    targets,
  );

  assert.deepEqual(result.submitted, targets);
  assert.equal(result.error, undefined);
  assert.equal(payloads.length, 2);
  assert.deepEqual(payloads[0], {
    TimeEntryOperation: "U",
    DataEntryProfile: "S4H_EXT",
    Pernr: "4711",
    WorkDate: "2026-11-02T00:00:00",
    Counter: "C1",
    ReleaseTimeEntry: "X",
  });
  assert.equal("TimeEntryDataFields" in (payloads[0] ?? {}), false);
});

test("submits nothing when the submit batch is rejected", async () => {
  const result = await submitTargets(
    session(async () => [], {
      submitEntries: async () => {
        throw new SapRequestError(500, "boom");
      },
    }),
    [{ counter: "C1", date: "2026-11-02", hours: "7", minutes: 420, source: "saved" }],
  );

  assert.deepEqual(result.submitted, []);
  assert.ok(result.error instanceof SapRequestError);
});

test("reconciles a matching SAP total", async () => {
  const reconciliation = await reconcileMonth(
    {} as SapMonthSession,
    RANGE,
    { hours: "8" },
    { readEntries: async () => [{ Pernr: "4711", TimeEntryDataFields: { CATSHOURS: "8" } }] },
  );

  assert.deepEqual(reconciliation, {
    sapHours: "8",
    previewHours: "8",
    difference: "0",
    matches: true,
    unsubmittedEntries: 0,
    unsubmittedHours: "0",
  });
});

test("reconciles a shortfall and an overage", async () => {
  const shortfall = await reconcileMonth(
    {} as SapMonthSession,
    RANGE,
    { hours: "8" },
    { readEntries: async () => [{ Pernr: "4711", TimeEntryDataFields: { CATSHOURS: "4" } }] },
  );
  assert.equal(shortfall.difference, "-4");
  assert.equal(shortfall.matches, false);

  const overage = await reconcileMonth(
    {} as SapMonthSession,
    RANGE,
    { hours: "8" },
    { readEntries: async () => [{ Pernr: "4711", TimeEntryDataFields: { CATSHOURS: "9" } }] },
  );
  assert.equal(overage.difference, "1");
  assert.equal(overage.matches, false);
});

test("reports status-10 entries left after the run", async () => {
  const reconciliation = await reconcileMonth(
    {} as SapMonthSession,
    RANGE,
    { hours: "8" },
    {
      readEntries: async () => [
        { Pernr: "4711", Status: "10", TimeEntryDataFields: { CATSHOURS: "4" } },
        { Status: "10", TimeEntryDataFields: { CATSHOURS: "2" } },
        { Status: "20", TimeEntryDataFields: { CATSHOURS: "2" } },
      ],
    },
  );

  assert.equal(reconciliation.unsubmittedEntries, 2);
  assert.equal(reconciliation.unsubmittedHours, "6");
});

test("reports a rejected reconciliation read", async () => {
  await assert.rejects(
    () =>
      reconcileMonth(
        {} as SapMonthSession,
        RANGE,
        { hours: "8" },
        {
          readEntries: async () => {
            throw new SapRequestError(500, "boom");
          },
        },
      ),
    SapRequestError,
  );
});

test("renders a saved block with saved and skipped days", () => {
  const text = renderApply(
    {
      action: "save",
      entries: [day("2026-11-02", "7")],
      skipped: [day("2026-11-03", "2")],
      hours: "7",
    },
    { color: false },
  );

  assert.equal(
    text,
    [
      "Saved 1 day \u00B7 7 h",
      "  Mon 02 Nov \u00B7 7 h",
      "Skipped 1 day already recorded in SAP \u00B7 2 h",
      "  Tue 03 Nov \u00B7 2 h",
    ].join("\n"),
  );
});

test("renders a saved day that cannot be submitted", () => {
  const text = renderApply(
    {
      action: "save",
      entries: [day("2026-11-02", "7")],
      skipped: [],
      withoutCounter: [day("2026-11-03", "9")],
      hours: "7",
    },
    { color: false },
  );

  assert.equal(
    text,
    [
      "Saved 1 day \u00B7 7 h",
      "  Mon 02 Nov \u00B7 7 h",
      "Cannot submit 1 day without an SAP counter \u00B7 9 h",
      "  Tue 03 Nov \u00B7 9 h",
    ].join("\n"),
  );
});

test("renders a dry run without claiming a save", () => {
  const text = renderApply(
    {
      action: "dry-run",
      entries: [day("2026-11-02", "7"), day("2026-11-03", "8")],
      skipped: [],
      hours: totalHoursOf([day("2026-11-02", "7"), day("2026-11-03", "8")]),
    },
    { color: false },
  );

  assert.match(text, /^Dry run: nothing was saved to SAP\./);
  assert.match(text, /Would save 2 days \u00B7 15 h/);
});

test("renders a semi-dry run with the saved day and the remaining days", () => {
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
      "Semi-dry run: only the first day was saved.",
      "Saved 1 day \u00B7 7 h",
      "  Mon 02 Nov \u00B7 7 h",
      "Skipped 1 day already recorded in SAP \u00B7 2 h",
      "  Tue 03 Nov \u00B7 2 h",
      "Not saved 1 day \u00B7 8 h",
      "  Wed 04 Nov \u00B7 8 h",
    ].join("\n"),
  );
});

test("renders an all-skipped semi-dry run without claiming a save", () => {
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
      "Semi-dry run: nothing was saved to SAP.",
      "No days to save.",
      "Skipped 1 day already recorded in SAP \u00B7 7 h",
      "  Mon 02 Nov \u00B7 7 h",
    ].join("\n"),
  );
});

test("renders an all-skipped save", () => {
  const text = renderApply(
    {
      action: "save",
      entries: [],
      skipped: [day("2026-11-02", "7")],
      hours: "0",
    },
    { color: false },
  );

  assert.equal(
    text,
    [
      "No days to save.",
      "Skipped 1 day already recorded in SAP \u00B7 7 h",
      "  Mon 02 Nov \u00B7 7 h",
    ].join("\n"),
  );
});

test("renders a submitted batch and the unsubmitted warning", () => {
  assert.equal(
    renderSubmit(
      {
        submitted: [
          { counter: "C1", date: "2026-11-02", hours: "7", minutes: 420, source: "saved" },
          { counter: "C2", date: "2026-11-03", hours: "8", minutes: 480, source: "saved" },
        ],
      },
      { color: false },
    ),
    "Submitted 2 days \u00B7 15 h",
  );

  assert.equal(
    renderUnsubmitted(
      { unsubmittedEntries: 2, unsubmittedHours: "8" },
      { color: false },
    ),
    "Still saved, not submitted: 2 days \u00B7 8 h",
  );
  assert.equal(
    renderUnsubmitted({ unsubmittedEntries: 0, unsubmittedHours: "0" }, { color: false }),
    null,
  );
});

test("renders matching and differing reconciliations", () => {
  assert.equal(
    renderReconciliation(
      {
        sapHours: "8",
        previewHours: "8",
        difference: "0",
        matches: true,
        unsubmittedEntries: 0,
        unsubmittedHours: "0",
      },
      { color: false },
    ),
    ["SAP total: 8 h", "Preview total: 8 h", "Totals match."].join("\n"),
  );

  assert.equal(
    renderReconciliation(
      {
        sapHours: "4",
        previewHours: "8",
        difference: "-4",
        matches: false,
        unsubmittedEntries: 1,
        unsubmittedHours: "4",
      },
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

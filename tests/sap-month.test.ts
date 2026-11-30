import assert from "node:assert/strict";
import { test } from "node:test";
import { planApply } from "../src/import/apply.ts";
import { openMonthSap } from "../src/import/sap-month.ts";
import type { SapClient, WorkListItem } from "../src/sap/client.ts";
import type { DayEntry } from "../src/jira/aggregate.ts";

const RANGE = { year: 2026, month: 11, from: "2026-11-01", to: "2026-11-30" };
const ENV = { S4_HOST: "https://tenant.example" };

const WORK_LIST: WorkListItem[] = [
  {
    Pernr: "4711",
    WorkListID: "",
    TaskGroupTitle: "Customer Projects: Billable",
    Attribute1: "System Architect (EAD)",
    Attribute2: "Client",
    TimeEntryDataFields: {
      SEBELP: "00035",
      SEBELN: "4500000216",
      RPROJ: "00026297",
      POSID: "AT0110012000001.1.10",
    },
  },
];

function day(date: string, hours: string): DayEntry {
  return {
    date,
    minutes: Math.round(Number(hours) * 60),
    hours,
    entryCount: 1,
    items: [],
    note: "",
    sapNote: "",
  };
}

test("reuses one session for the month read, the work list, and the apply", async () => {
  let sessions = 0;
  let reads = 0;
  let writes = 0;
  const payloads: Record<string, unknown>[] = [];

  const client = {
    async readEntries(date: string) {
      reads += 1;
      return date === "2026-11-03"
        ? [{ Pernr: "4711", TimeEntryDataFields: { CATSHOURS: "8" } }]
        : [];
    },
    async readWorkList(_employeeId: string) {
      return WORK_LIST;
    },
    async addEntries(batch: Record<string, unknown>[]) {
      writes += 1;
      payloads.push(...batch);
      return batch.map((_, index) => ({
        status: 201,
        body: "",
        data: { d: { Counter: `C${index + 1}` } },
      }));
    },
  };

  const sap = await openMonthSap(RANGE, { hours: "8", entries: 1 }, ENV, {
    obtainSessionCookie: async () => {
      sessions += 1;
      return "COOKIE";
    },
    createClient: () => client as unknown as SapClient,
  });

  assert.equal(sessions, 1);
  assert.equal(reads, 30);
  assert.deepEqual(sap.comparison.recordedDates, ["2026-11-03"]);
  assert.equal(sap.assignments.length, 1);
  assert.equal(
    sap.assignments[0]?.label,
    "Customer Projects: Billable \u00B7 System Architect (EAD) \u00B7 Client",
  );

  const assignment = sap.assignments[0]?.assignment ?? {};
  const result = await sap.apply(
    planApply([day("2026-11-02", "8")], sap.comparison.recordedDates),
    assignment,
  );

  assert.equal(writes, 1);
  assert.equal(reads, 30);
  assert.equal(payloads[0]?.WorkDate, "2026-11-02T00:00:00");
  assert.equal(payloads[0]?.Pernr, "4711");
  const fields = payloads[0]?.TimeEntryDataFields as Record<string, unknown>;
  assert.equal(fields.SEBELP, "00035");
  assert.equal(fields.SEBELN, "4500000216");
  assert.equal(fields.RPROJ, "00026297");
  assert.equal(fields.POSID, "AT0110012000001.1.10");
  assert.deepEqual(result.created.map((entry) => entry.date), ["2026-11-02"]);
  assert.deepEqual(result.counters, { "2026-11-02": "C1" });
  assert.deepEqual(sap.unsubmittedBefore, []);
});

test("exposes one candidate per work-list task", async () => {
  const items: WorkListItem[] = [
    ...WORK_LIST,
    {
      Pernr: "4711",
      WorkListID: "WL-2",
      TaskGroupTitle: "Second project",
      Attribute1: "Developer",
      TimeEntryDataFields: { RPROJ: "00024223", POSID: "" },
    },
  ];

  const sap = await openMonthSap(RANGE, { hours: "0", entries: 0 }, ENV, {
    obtainSessionCookie: async () => "COOKIE",
    createClient: () =>
      ({
        async readEntries() {
          return [{ Pernr: "4711" }];
        },
        async readWorkList() {
          return items;
        },
      }) as unknown as SapClient,
  });

  assert.equal(sap.assignments.length, 2);
  assert.equal(sap.assignments[1]?.label, "Second project \u00B7 Developer");
  assert.deepEqual(sap.assignments[1]?.assignment, { RPROJ: "00024223" });
});

test("skips the work list when no employee is found", async () => {
  let workListReads = 0;
  const sap = await openMonthSap(RANGE, { hours: "0", entries: 0 }, ENV, {
    obtainSessionCookie: async () => "COOKIE",
    createClient: () =>
      ({
        async readEntries() {
          return [];
        },
        async readWorkList() {
          workListReads += 1;
          return WORK_LIST;
        },
      }) as unknown as SapClient,
    discoverEmployee: async () => undefined,
  });

  assert.equal(sap.employeeId, undefined);
  assert.deepEqual(sap.assignments, []);
  assert.equal(workListReads, 0);
});

test("exposes no candidates when the work list is empty", async () => {
  const sap = await openMonthSap(RANGE, { hours: "0", entries: 0 }, ENV, {
    obtainSessionCookie: async () => "COOKIE",
    createClient: () =>
      ({
        async readEntries() {
          return [{ Pernr: "4711" }];
        },
        async readWorkList() {
          return [];
        },
      }) as unknown as SapClient,
  });

  assert.deepEqual(sap.assignments, []);
});

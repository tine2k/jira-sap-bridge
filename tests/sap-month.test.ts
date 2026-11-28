import assert from "node:assert/strict";
import { test } from "node:test";
import { planApply } from "../src/import/apply.ts";
import { openMonthSap } from "../src/import/sap-month.ts";
import type { SapClient } from "../src/sap/client.ts";
import type { DayEntry } from "../src/jira/aggregate.ts";

const RANGE = { year: 2026, month: 11, from: "2026-11-01", to: "2026-11-30" };
const ENV = { S4_HOST: "https://tenant.example", EMPLOYEE_ID: "4711" };

function day(date: string, hours: string): DayEntry {
  return {
    date,
    minutes: Math.round(Number(hours) * 60),
    hours,
    entryCount: 1,
    items: [],
    note: "",
    truncatedKeys: [],
  };
}

test("reuses one session for the month read and the apply without another read", async () => {
  let sessions = 0;
  let reads = 0;
  let writes = 0;
  const payloads: Record<string, unknown>[] = [];

  const client = {
    async readEntries(_employeeId: string, date: string) {
      reads += 1;
      return date === "2026-11-03" ? [{ TimeEntryDataFields: { CATSHOURS: "8" } }] : [];
    },
    async addEntry(payload: Record<string, unknown>) {
      writes += 1;
      payloads.push(payload);
      return { status: 201, data: {} };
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

  const result = await sap.apply(planApply([day("2026-11-02", "8")], sap.comparison.recordedDates));

  assert.equal(writes, 1);
  assert.equal(reads, 30);
  assert.equal(payloads[0]?.WorkDate, "2026-11-02T00:00:00");
  assert.deepEqual(result.created.map((entry) => entry.date), ["2026-11-02"]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConnectionConfig } from "../src/config.ts";
import {
  compareMonth,
  compareTotals,
  discoverEmployee,
  readMonthEntries,
  renderComparison,
} from "../src/import/sap-compare.ts";
import { SapClient, SapRequestError, type TimeEntry } from "../src/sap/client.ts";
import { fakeFetch } from "./helpers.ts";

const ENV = { S4_HOST: "https://tenant.example" };

function byDate(days: Record<string, TimeEntry[]>): Map<string, TimeEntry[]> {
  return new Map(Object.entries(days));
}

test("sums CATSHOURS across strings and numbers", () => {
  const comparison = compareTotals(
    byDate({
      "2026-11-02": [
        { TimeEntryDataFields: { CATSHOURS: "7.5" } },
        { TimeEntryDataFields: { CATSHOURS: "0.5" } },
      ],
      "2026-11-03": [
        { TimeEntryDataFields: { CATSHOURS: 1.25 } },
        { TimeEntryDataFields: {} },
        { TimeEntryDataFields: { CATSHOURS: "not a number" } },
      ],
    }),
  );

  assert.deepEqual(comparison, {
    recordedHours: "9.25",
    recordedDays: 2,
    recordedDates: ["2026-11-02", "2026-11-03"],
  });
});

test("an empty month records zero hours", () => {
  assert.deepEqual(compareTotals(new Map()), {
    recordedHours: "0",
    recordedDays: 0,
    recordedDates: [],
  });
});

test("rounds floating-point sums to two decimals", () => {
  const comparison = compareTotals(
    byDate({
      "2026-11-02": [
        { TimeEntryDataFields: { CATSHOURS: "1.1" } },
        { TimeEntryDataFields: { CATSHOURS: "2.2" } },
      ],
    }),
  );

  assert.equal(comparison.recordedHours, "3.3");
});

test("counts one day for several entries on the same day", () => {
  const comparison = compareTotals(
    byDate({
      "2026-11-02": [
        { TimeEntryDataFields: { CATSHOURS: "4" } },
        { TimeEntryDataFields: { CATSHOURS: "4" } },
      ],
    }),
  );

  assert.equal(comparison.recordedDays, 1);
  assert.equal(comparison.recordedHours, "8");
});

test("reads every day of the month for the configured employee", async () => {
  const seen: string[] = [];
  const comparison = await compareMonth(
    { year: 2026, month: 11, from: "2026-11-01", to: "2026-11-30" },
    ENV,
    {
      obtainSessionCookie: async () => "COOKIE",
      createClient: () => ({}) as SapClient,
      readEntries: async (_client, date) => {
        seen.push(date);
        return [];
      },
      discoverEmployee: async () => "4711",
    },
  );

  assert.equal(seen.length, 30);
  assert.equal(seen[0], "2026-11-01");
  assert.equal(seen.at(-1), "2026-11-30");
  assert.deepEqual(comparison, {
    recordedHours: "0",
    recordedDays: 0,
    recordedDates: [],
  });
});

test("lists the days that hold SAP entries", async () => {
  const comparison = await compareMonth(
    { year: 2026, month: 11, from: "2026-11-01", to: "2026-11-30" },
    ENV,
    {
      obtainSessionCookie: async () => "COOKIE",
      createClient: () => ({}) as SapClient,
      readEntries: async (_client, date) =>
        date === "2026-11-03" || date === "2026-11-02"
          ? [{ Pernr: "4711", TimeEntryDataFields: { CATSHOURS: "1" } }]
          : [],
    },
  );

  assert.deepEqual(comparison.recordedDates, ["2026-11-02", "2026-11-03"]);
  assert.equal(comparison.recordedHours, "2");
  assert.equal(comparison.recordedDays, 2);
});

test("passes the session cookie to the client", async () => {
  let created: ConnectionConfig | undefined;
  await compareMonth({ year: 2026, month: 11, from: "2026-11-02", to: "2026-11-02" }, ENV, {
    obtainSessionCookie: async () => "SAP_SESSIONID_L54_100=COOKIE",
    createClient: (config) => {
      created = config;
      return {} as SapClient;
    },
    readEntries: async () => [],
    discoverEmployee: async () => "4711",
  });

  assert.equal(created?.sessionCookie, "SAP_SESSIONID_L54_100=COOKIE");
});

test("reads with GET only", async () => {
  const calls: Parameters<typeof fakeFetch>[1] = [];
  const fetchImpl = fakeFetch(
    [
      () =>
        new Response(
          JSON.stringify({
            d: { results: [{ Pernr: "4711", TimeEntryDataFields: { CATSHOURS: "8" } }] },
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
    ],
    calls,
  );

  const comparison = await compareMonth(
    { year: 2026, month: 11, from: "2026-11-02", to: "2026-11-02" },
    ENV,
    {
      obtainSessionCookie: async () => "COOKIE",
      createClient: (config) => new SapClient(config, fetchImpl),
    },
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, "GET");
  assert.equal(calls[0]?.headers.cookie, "COOKIE");
  assert.equal(comparison.recordedHours, "8");
  assert.equal(comparison.recordedDays, 1);
});

test("takes the employee from the month's first entry", async () => {
  const { byDate, employeeId } = await readMonthEntries(
    { client: {} as SapClient, profile: "S4H_EXT" },
    { year: 2026, month: 11, from: "2026-11-02", to: "2026-11-03" },
    {
      readEntries: async (_client, date) =>
        date === "2026-11-02" ? [{ Pernr: "4711" }] : [],
    },
  );

  assert.equal(employeeId, "4711");
  assert.equal(byDate.size, 2);
});

test("discovers the employee when the month is empty", async () => {
  const { employeeId } = await readMonthEntries(
    { client: {} as SapClient, profile: "S4H_EXT" },
    { year: 2026, month: 11, from: "2026-11-02", to: "2026-11-02" },
    {
      readEntries: async () => [],
      discoverEmployee: async () => "4712",
    },
  );

  assert.equal(employeeId, "4712");
});

test("leaves the employee empty when no entry can supply it", async () => {
  const { byDate, employeeId } = await readMonthEntries(
    { client: {} as SapClient, profile: "S4H_EXT" },
    { year: 2026, month: 11, from: "2026-11-02", to: "2026-11-02" },
    {
      readEntries: async () => [],
      discoverEmployee: async () => undefined,
    },
  );

  assert.equal(employeeId, "");
  assert.equal(byDate.size, 1);
});

test("discovers the employee from a bounded range read", async () => {
  const calls: string[] = [];
  const client = {
    async readEntriesSince(date: string) {
      calls.push(date);
      return [{ Pernr: "4711" }];
    },
    async readEntries() {
      throw new Error("unexpected day read");
    },
  } as unknown as SapClient;

  const found = await discoverEmployee(client, {
    year: 2026,
    month: 11,
    from: "2026-11-02",
    to: "2026-11-02",
  });

  assert.equal(found, "4711");
  assert.deepEqual(calls, ["2021-11-01"]);
});

test("falls back to monthly probes when the range is rejected", async () => {
  let rangeCalls = 0;
  const dayCalls: string[] = [];
  const client = {
    async readEntriesSince() {
      rangeCalls += 1;
      throw new SapRequestError(500, "not supported");
    },
    async readEntries(date: string) {
      dayCalls.push(date);
      return date === "2026-10-31" ? [{ Pernr: "4711" }] : [];
    },
  } as unknown as SapClient;

  const found = await discoverEmployee(client, {
    year: 2026,
    month: 11,
    from: "2026-11-02",
    to: "2026-11-02",
  });

  assert.equal(found, "4711");
  assert.equal(rangeCalls, 1);
  assert.deepEqual(dayCalls, ["2026-10-31"]);
});

test("renders recorded and insert totals as days", () => {
  const text = renderComparison(
    { recordedHours: "4", recordedDays: 1, recordedDates: ["2026-11-04"] },
    { hours: "16", days: 8 },
    { color: false },
  );

  assert.equal(
    text,
    ["SAP recorded: 4 h across 1 day", "Import would insert: 16 h across 8 days"].join("\n"),
  );
});

test("renders the sample month without counting recorded hours as inserts", () => {
  const text = renderComparison(
    { recordedHours: "7", recordedDays: 1, recordedDates: ["2026-11-02"] },
    { hours: "152", days: 19 },
    { color: false },
  );

  assert.equal(
    text,
    ["SAP recorded: 7 h across 1 day", "Import would insert: 152 h across 19 days"].join("\n"),
  );
});

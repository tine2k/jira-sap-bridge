import assert from "node:assert/strict";
import { test } from "node:test";
import type { JiraConfig } from "../src/jira/config.ts";
import {
  fetchIdentity,
  fetchMonthWorklogs,
  greetingNameOf,
  JiraAuthError,
  JiraRequestError,
  JiraTransportError,
  type JiraIdentity,
} from "../src/jira/tempo.ts";
import { fakeFetch, type RecordedCall } from "./helpers.ts";

const RANGE = { year: 2026, month: 11, from: "2026-11-01", to: "2026-11-30" };

const CONFIG: JiraConfig = {
  host: "https://jira.example",
  pat: "pat-value",
  timeoutMs: 5000,
};

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const MYSELF = { key: "JIRAUSER28125", name: "conmmaiermoe", displayName: "Maier-Moessner Martin" };

const IDENTITY: JiraIdentity = {
  workerKey: "JIRAUSER28125",
  displayName: "Maier-Moessner Martin",
};

function worklogs() {
  return [
    {
      tempoWorklogId: 1,
      started: "2026-11-02 00:00:00.000",
      timeSpentSeconds: 10800,
      comment: "Daily, Refinement, UI JX",
      worker: "JIRAUSER28125",
      issue: { key: "WBISBIT-14164", summary: "GPT 2026 - Scrum Events" },
    },
    {
      tempoWorklogId: 2,
      started: "2026-11-03 00:00:00.000",
      timeSpentSeconds: 5400,
      comment: "",
      worker: "JIRAUSER28125",
      issue: { key: "WBISBIT-14173", summary: "GPT 2026 - Software Solution Architecture" },
    },
  ];
}

function callsWith(worklogList: unknown[]): {
  calls: RecordedCall[];
  fetchImpl: ReturnType<typeof fakeFetch>;
} {
  const calls: RecordedCall[] = [];
  const fetchImpl = fakeFetch([() => json(worklogList)], calls);
  return { calls, fetchImpl };
}

function failingWith(response: () => Response): ReturnType<typeof fakeFetch> {
  return fakeFetch([response], []);
}

test("maps worklogs to rows", async () => {
  const { fetchImpl } = callsWith(worklogs());
  const result = await fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl);
  assert.deepEqual(result.rows, [
    {
      issueKey: "WBISBIT-14164",
      description: "Daily, Refinement, UI JX",
      workDate: "2026-11-02",
      minutes: 180,
    },
    {
      issueKey: "WBISBIT-14173",
      description: "",
      workDate: "2026-11-03",
      minutes: 90,
    },
  ]);
  assert.deepEqual(result.warnings, []);
});

test("greets with the second part of the display name", () => {
  assert.equal(greetingNameOf("Maier-Moessner Martin"), "Martin");
});

test("greets with the second part when the name has more parts", () => {
  assert.equal(greetingNameOf("Jan van der Berg"), "van");
});

test("greets with the whole display name when it has one part", () => {
  assert.equal(greetingNameOf("Martin"), "Martin");
});

test("ignores surrounding whitespace in the display name", () => {
  assert.equal(greetingNameOf("  Martin  "), "Martin");
});

test("produces no greeting name for a blank display name", () => {
  assert.equal(greetingNameOf(""), null);
  assert.equal(greetingNameOf("   "), null);
  assert.equal(greetingNameOf(undefined), null);
});

test("reads the identity with one request", async () => {
  const calls: RecordedCall[] = [];
  const fetchImpl = fakeFetch([() => json(MYSELF)], calls);

  const identity = await fetchIdentity(CONFIG, fetchImpl);

  assert.deepEqual(identity, {
    workerKey: "JIRAUSER28125",
    displayName: "Maier-Moessner Martin",
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, "GET");
  assert.equal(calls[0]?.url, "https://jira.example/rest/api/2/myself");
  assert.equal(calls[0]?.headers.authorization, "Bearer pat-value");
});

test("searches for the identity's worker", async () => {
  const { calls, fetchImpl } = callsWith(worklogs());
  await fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl);

  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, "POST");
  assert.equal(calls[0]?.url, "https://jira.example/rest/tempo-timesheets/4/worklogs/search");
  assert.equal(calls[0]?.headers.authorization, "Bearer pat-value");
  assert.deepEqual(JSON.parse(calls[0]?.body ?? ""), {
    from: "2026-11-01",
    to: "2026-11-30",
    worker: ["JIRAUSER28125"],
  });
});

test("accepts a date-only started value", async () => {
  const { fetchImpl } = callsWith([
    { ...worklogs()[0], started: "2026-11-04" },
  ]);
  const result = await fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl);
  assert.equal(result.rows[0]?.workDate, "2026-11-04");
});

test("returns nothing for an empty month", async () => {
  const { fetchImpl } = callsWith([]);
  const result = await fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl);
  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.warnings, []);
});

test("rounds a duration that is not a whole minute and warns", async () => {
  const { fetchImpl } = callsWith([
    { ...worklogs()[0], timeSpentSeconds: 90 },
  ]);
  const result = await fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl);
  assert.equal(result.rows[0]?.minutes, 2);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0]?.reference ?? "", /WBISBIT-14164 2026-11-02/);
  assert.match(result.warnings[0]?.message ?? "", /90 s is not a whole minute/);
});

test("skips a row with an invalid work date", async () => {
  const { fetchImpl } = callsWith([
    { ...worklogs()[0], started: "not-a-date" },
    worklogs()[1],
  ]);
  const result = await fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl);
  assert.equal(result.rows.length, 1);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0]?.message ?? "", /not a real calendar date/);
});

test("skips a row with a non-positive duration", async () => {
  const { fetchImpl } = callsWith([
    { ...worklogs()[0], timeSpentSeconds: 0 },
    { ...worklogs()[1], timeSpentSeconds: 20 },
  ]);
  const result = await fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl);
  assert.deepEqual(result.rows, []);
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[0]?.message ?? "", /not a positive number of seconds/);
  assert.match(result.warnings[1]?.message ?? "", /rounds to zero minutes/);
});

test("skips a row without an issue key", async () => {
  const { fetchImpl } = callsWith([
    { ...worklogs()[0], issue: undefined },
    worklogs()[1],
  ]);
  const result = await fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl);
  assert.equal(result.rows.length, 1);
  assert.match(result.warnings[0]?.reference ?? "", /worklog 1/);
  assert.match(result.warnings[0]?.message ?? "", /no issue key/);
});

test("treats a missing comment as an empty description", async () => {
  const { fetchImpl } = callsWith([{ ...worklogs()[0], comment: undefined }]);
  const result = await fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl);
  assert.equal(result.rows[0]?.description, "");
});

test("reports a rejected token", async () => {
  const fetchImpl = failingWith(() => new Response("nope", { status: 401 }));
  await assert.rejects(
    () => fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl),
    (error: unknown) => {
      assert.ok(error instanceof JiraAuthError);
      assert.equal(error.status, 401);
      assert.match(error.message, /JIRA_PAT/);
      return true;
    },
  );
});

test("reports a forbidden token with the Tempo hint", async () => {
  const fetchImpl = failingWith(() => new Response("nope", { status: 403 }));
  await assert.rejects(
    () => fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl),
    (error: unknown) => {
      assert.ok(error instanceof JiraAuthError);
      assert.match(error.message, /Tempo/);
      return true;
    },
  );
});

test("reports another non-2xx status with its body", async () => {
  const fetchImpl = failingWith(() => new Response("boom", { status: 500 }));
  await assert.rejects(
    () => fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fetchImpl),
    (error: unknown) => {
      assert.ok(error instanceof JiraRequestError);
      assert.equal(error.status, 500);
      assert.equal(error.body, "boom");
      return true;
    },
  );
});

test("reports a non-array search response", async () => {
  const calls: RecordedCall[] = [];
  const fake = fakeFetch([() => json({ results: [] })], calls);
  await assert.rejects(
    () => fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fake),
    (error: unknown) => {
      assert.ok(error instanceof JiraRequestError);
      assert.match(error.message, /did not return a list/);
      return true;
    },
  );
});

test("reports a transport failure", async () => {
  const calls: RecordedCall[] = [];
  const fake = fakeFetch(
    [
      () => {
        throw new TypeError("fetch failed");
      },
    ],
    calls,
  );
  await assert.rejects(
    () => fetchMonthWorklogs(RANGE, CONFIG, IDENTITY, fake),
    (error: unknown) => {
      assert.ok(error instanceof JiraTransportError);
      assert.match(error.message, /Could not reach https:\/\/jira\.example/);
      return true;
    },
  );
});

test("reports a missing user key", async () => {
  const calls: RecordedCall[] = [];
  const fake = fakeFetch([() => json({ displayName: "No Key" })], calls);
  await assert.rejects(
    () => fetchIdentity(CONFIG, fake),
    (error: unknown) => {
      assert.ok(error instanceof JiraRequestError);
      assert.match(error.message, /did not return a user key/);
      return true;
    },
  );
});

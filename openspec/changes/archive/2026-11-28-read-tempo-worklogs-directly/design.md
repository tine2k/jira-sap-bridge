# Design

## Context

The importer currently turns a downloaded CSV into `RawRow[]` and everything downstream (`aggregate`, `preview`, `summary`, `apply`, `sap-*`) works on that shape. See `proposal.md` for why the CSV is going away and `specs/jira-timesheet-import/spec.md` for the required behaviour.

The runtime is Node >= 22 (global `fetch`), the target is Jira Data Center 11.3.12, where basic authentication is disabled and a personal access token is the supported script authentication. Tempo DC exposes `POST {JIRA_HOST}/rest/tempo-timesheets/4/worklogs/search` on the same host, so one host and one token cover both calls.

## Goals / Non-Goals

**Goals:**

- One seam for the source: `src/jira/tempo.ts` returns the same `RawRow[]` the CSV parser returned, so preview and SAP code do not learn about Tempo.
- One place that decides the month, one place that talks to Jira, one place that formats output.
- The run makes no request to Jira before the user confirms the month, and no write request to any system.

**Non-Goals:**

- Reading other users' worklogs, teams, accounts, or approvals.
- Writing worklogs back to Tempo or Jira.
- Any CSV support, compatibility shim, or config switch between sources.
- Pagination, caching, or retry logic beyond reporting a failure.

## Decisions

**Tempo DC search instead of Jira-native worklogs.** Jira's own worklog API needs a JQL search (`worklogAuthor` + `worklogDate`) followed by one worklog request per issue, and it has no comment-equivalent for Tempo attributes. The Tempo endpoint returns issue key, issue summary, comment, work date, duration, and account key in one array. It also returns `startDate` as a wall-clock string, so no timezone conversion is needed. The Jira route stays available if Tempo access ever has to go.

**Two requests per run, both reads.** `GET /rest/api/2/myself` supplies the worker key for the filter and the display name for nothing else; `POST .../worklogs/search` with `{from, to, worker: [key]}` supplies the month. The search endpoint returns a bare array with no pagination, so a month for one user is a single call. Passing `worker` matters: without it the response covers every user the token may see.

**Verified on the tenant (Jira DC 11.3.12, Tempo DC).** The PAT is accepted by both endpoints with `Authorization: Bearer`, the response is a bare array, and November 2026 returned 73 worklogs for the token owner. The wire uses the OpenAPI bean's XML aliases, not its property names: the work date arrives as `started` (`"2026-11-02 00:00:00.000"`, 23 characters, no timezone) while `startDate`, `workerKey` and `jiraWorklogId` are absent, and the author key arrives as `worker` (`"JIRAUSER28125"`). `issue.key`, `issue.summary`, `comment`, `timeSpentSeconds` and `attributes` match the documentation. Every worklog in the sample had a comment and a whole-minute duration.

**PAT as `Authorization: Bearer` on both calls.** No basic auth (disabled on Jira 11), no cookies, no browser. Config is loaded eagerly by `loadJiraConfig(env)` before the confirmation prompt, so a missing `JIRA_HOST` or `JIRA_PAT` fails before any interaction and before any request. `TIMEOUT_MS` is reused as the request timeout rather than adding a second knob.

**Keep the `RawRow` boundary, shrink the type.** The pipeline only ever used issue key, description, date, and minutes; `issueSummary`, `fullName`, `period`, `line`, and `outsideSelectedMonth` existed for CSV parsing, the filename comparison, and the outside-month guard. All five go. `RowWarning.line` becomes a `reference` string (issue key plus date, or the Tempo worklog id) because line numbers no longer mean anything.

**Seconds become minutes with an explicit rounding.** The pipeline is minute-based (`formatHours` renders hours from minutes). `Math.round(seconds / 60)` is the conversion; a worklog whose seconds are not a whole minute produces a row warning instead of silently absorbing the remainder.

**`aggregate.ts` drops the fallback.** An empty description yields a note segment with the key alone, which `buildNote` already handled. Nothing else in aggregation changes.

**Month determination reuses `defaultMonth` and deletes `pickDefaultMonth`.** `defaultMonth(today, 10)` already encodes days 1–10 → previous month and 11–31 → current month and is covered by tests. The "pick among offered months" helper loses its only caller.

**Confirmation is a `confirm` defaulting to yes, not a chooser.** The derived month is the answer in the overwhelming majority of runs; a chooser would reintroduce the decision the date rule just removed. The prompt names the month and the range, e.g. `Read 2026-11-01 - 2026-11-30 from Jira?`, and declining exits with the existing cancel status.

**`fetchWorklogs` is injected.** `ImportDependencies` already accepts `openSap` for tests; it gets the same treatment, so `import-main` tests assert ordering (no source call before confirmation) with a fake and never touch the network.

## Risks / Trade-offs

- **Tempo's servlet may not accept a Jira PAT for its own endpoints.** The DC OpenAPI text says "requires basic authentication", but Jira 11 removed basic auth, and community usage sends PATs as bearer to the same servlet. → Verify with a one-day probe against the tenant before building: `/myself`, then a search for a day with known worklogs. If it fails, the fallback is the Jira-native route, which changes only `src/jira/tempo.ts`.
- **`startDate` format may differ from the documented `yyyy-MM-dd HH:mm:ss.SSS`.** → Confirmed: the field is called `started` and carries exactly that format. Take the first ten characters and validate them as a calendar date; a malformed value becomes a row warning, not a crash.
- **No pagination on the search result.** A pathological month could return a large array. → Accept it for a single user and a single month; narrow the range later if it ever matters.
- **Rounding works against reconciliation.** Non-whole-minute worklogs lose up to 30 s each, while SAP only accepts the rendered hours. → Warn per affected worklog so the difference is visible in the preview rather than at reconciliation time.
- **A rejected token looks like a generic failure.** → Map 401 and 403 to distinct messages naming `JIRA_PAT` and Tempo access, so the fix is obvious.

## Migration Plan

1. Delete `src/jira/{csv,filename,fields}.ts`, `src/import/{config,discover}.ts`, `csv-sample/`, and the corresponding tests.
2. Add `src/jira/config.ts` and `src/jira/tempo.ts`; simplify `src/jira/types.ts`.
3. Rewire `src/import/main.ts`: derive month, confirm, fetch, preview, then the unchanged SAP flow.
4. Update `aggregate.ts`, `preview.ts`, and `month.ts` for the removed fields and warnings.
5. Remove `csv-parse`, update `.env.example` and `README.md`, run `npm test` and `npx tsc --noEmit`.

Rollback is the reverse of steps 1–5; no data is written anywhere by this change, so there is nothing to undo outside the repository.

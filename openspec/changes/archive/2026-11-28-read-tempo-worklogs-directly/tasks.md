# Tasks

## 1. Verify Tempo access and configure Jira

- [x] 1.1 Probe the tenant with a real PAT: `GET /rest/api/2/myself`, then `POST /rest/tempo-timesheets/4/worklogs/search` with `{from, to, worker:[key]}` for one day that has known worklogs. Record the actual field names for `startDate`, `comment`, `timeSpentSeconds`, and `issue.key` in `design.md`. Stop and reopen the design if the servlet rejects the PAT.
- [x] 1.2 Add `src/jira/config.ts` with `loadJiraConfig(env)` reading `JIRA_HOST` and `JIRA_PAT`, reusing `ConfigError` and its `missing` list. Verify with `tests/jira-config.test.ts` covering both present, each missing, and blank values.

## 2. Read worklogs from Tempo

- [x] 2.1 Simplify `src/jira/types.ts`: `RawRow` keeps `issueKey`, `description`, `workDate`, `minutes`; `RowWarning.line` becomes `reference`; rename `ExportReadResult` to a worklog result. Verify `npx tsc --noEmit` reports every caller that must change.
- [x] 2.2 Implement `src/jira/tempo.ts`: `fetchMonthWorklogs(range, config, fetchImpl)` performing the `/myself` lookup, the month search filtered by worker key, and mapping each worklog to a `RawRow`, with distinct errors for 401, 403, other non-2xx, and transport failures. Verify with `tests/tempo.test.ts` using a stubbed fetch for the mapping table and every error case.
- [x] 2.3 Convert durations with `Math.round(seconds / 60)` and emit a row warning when `timeSpentSeconds % 60 !== 0`. Verify in `tests/tempo.test.ts` that 5400 s becomes 90 minutes and 90 s becomes 2 minutes plus a warning.
- [x] 2.4 Take the work date from the first ten characters of `startDate` and validate it as a calendar date, turning a malformed value into a row warning. Verify in `tests/tempo.test.ts` for `yyyy-MM-dd`, `yyyy-MM-dd HH:mm:ss.SSS`, and an invalid value.

## 3. Adapt aggregation and preview

- [x] 3.1 Remove the `Issue summary` fallback from `src/jira/aggregate.ts` so an empty description contributes only the issue key. Verify `tests/aggregate.test.ts` replaces the fallback case with a key-only note case and still passes.
- [x] 3.2 Update `src/jira/preview.ts`: drop `filenameName`, the `outside-month`, `name-mismatch`, and `period-mismatch` warning kinds, and the outside-month exclusion; key row warnings by reference. Verify `tests/preview.test.ts` and `tests/summary.test.ts` cover the remaining warning kinds and the zero-worklog month.

## 4. Rewire the import flow

- [x] 4.1 Delete `pickDefaultMonth` from `src/import/month.ts` and its tests, keeping `defaultMonth`, `previousMonth`, and `monthRange`. Verify `tests/month.test.ts` covers days 1, 10, 11, and 31 plus the year-boundary case.
- [x] 4.2 Rewrite the first half of `src/import/main.ts`: derive the month with `defaultMonth(today)`, confirm it before any request, fetch through an injectable `fetchWorklogs`, and print the preview table directly; remove the export discovery, picker, greeting, and file parsing. Verify `tests/import-main.test.ts` asserts no source call before confirmation, cancel exits 130 without a call, and a confirmed run reaches the preview.
- [x] 4.3 Delete `src/jira/{csv,filename,fields}.ts`, `src/import/{config,discover}.ts`, `csv-sample/`, their four test files, and the `csv-parse` dependency. Verify `npm test` and `npx tsc --noEmit` pass with no reference to the deleted modules.

## 5. Document the new setup

- [x] 5.1 Update `.env.example`: remove `JIRA_EXPORT_DIR`, add `JIRA_HOST` and `JIRA_PAT` with a note that the token needs Tempo Timesheets access. Verify the file lists exactly the variables the code reads.
- [x] 5.2 Rewrite the monthly import section of `README.md`: remove the download-and-pick workflow, describe the derived month, the confirmation prompt, the PAT setup, and the new sample output. Verify every command and variable named in the README matches the code.

## 6. Integration check

- [x] 6.1 Run `npm test`, `npx tsc --noEmit`, and `openspec validate read-tempo-worklogs-directly --strict`. Verify all three pass.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Commit the implementation together with the archived change directory.

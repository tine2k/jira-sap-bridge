# Tasks

## 1. Verify the discovery query

- [x] 1.1 Issue one read-only `TimeEntryCollection?$filter=WorkDate ge datetime'<five years ago>'&$top=1` request against the tenant after login and record whether it returns 200 with a row, or which error it returns; verify by the observed status and body.
- [x] 1.2 Implement `discoverEmployee` using the verified range query, or the bounded month scan from `design.md` when the range is rejected; verify with a unit test for the chosen path and one read-only manual run.

## 2. SAP client

- [x] 2.1 Change `SapClient.readEntries` to take only the date and drop the `Pernr` condition; verify a client test asserts the request URL contains only the `WorkDate` filter.
- [x] 2.2 Add `SapClient.readWorkList(employeeId)` that reads `WorkListCollection` and parses `d.results`; verify with a client test using a fixture response.
- [x] 2.3 Normalize a work-list row into an assignment of `SEBELP`, `SEBELN`, `RPROJ`, and `POSID`, ignoring empty values; verify with unit tests for a full row, a partial row, and a row with none.

## 3. Session and month read

- [x] 3.1 Change `readMonthEntries` to return the per-day map plus the employee number found in the first non-empty day; verify with a month that has entries on several days.
- [x] 3.2 Call `discoverEmployee` when the selected month has no entries; verify with a stub that returns a number from history and one that returns none.
- [x] 3.3 Read the work list in `openMonthSap` after the month read and expose the candidates on `MonthSap`; verify tests for zero, one, and several rows.
- [x] 3.4 Change `applyPlan`/`buildEntryPayload` to take the chosen assignment instead of `extraDataFields`; verify a test asserts the created payload carries the selected `SEBELP`, `SEBELN`, `RPROJ`, and `POSID`.

## 4. Selection and reporting

- [x] 4.1 After the apply choice, use the single candidate silently and print the task, ask with a select when several exist, and fail when none exist; verify a test for each branch.
- [x] 4.2 Ensure a dry run never asks for a task and sends no create request; verify with a test that records the prompts and requests.
- [x] 4.3 Report the employee and assignment failures through the existing SAP error path; verify `import-main` tests for both messages and non-zero exits.

## 5. Configuration and documentation

- [x] 5.1 Remove `loadEmployeeConfig`, `ImportEntryConfig.employeeId`, and `ImportEntryConfig.extraDataFields`, keeping `profile`; verify `config.test.ts` covers the default profile and rejects an invalid `ENTRY_PROFILE`.
- [x] 5.2 Remove `EMPLOYEE_ID` and `ENTRY_EXTRA_DATA_FIELDS` from `.env.example` and the README table; verify no remaining references outside `openspec/` history.
- [x] 5.3 Update the `import-main` missing-configuration case so it expects only the `S4_*` settings; verify the test passes.

## 6. Integration

- [x] 6.1 Run `npm test` and `npx tsc --noEmit`; verify both succeed.
- [x] 6.2 Run `npm run import -- --semi-dry-run` against the tenant and verify it prints the resolved employee and the single work-list task, writes at most one entry, and reports the discovered values; confirm in SAP that the entry carries the task's assignment.

## Workflow follow-up

- Archive the change after review and commit the working tree, including the archived change directory.

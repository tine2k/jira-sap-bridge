# Tasks

## 1. Entry configuration and payload

- [x] 1.1 Add an import entry-config loader in `src/config.ts` that requires `EMPLOYEE_ID` and reads optional `ENTRY_PROFILE` and `ENTRY_EXTRA_DATA_FIELDS` without requiring `ENTRY_DATE` or `ENTRY_HOURS`; verify `tests/config.test.ts` covers the defaults, overrides, and a missing employee ID.
- [x] 1.2 Refactor `buildEntryPayload` in `src/sap/entry.ts` to accept the fields shared by `add` and the import, then build one daily payload from date, aggregated hours, and aggregated note; verify `tests/entry.test.ts` keeps the existing `add` payload assertions and adds a daily-import payload assertion.

## 2. Month session and recorded days

- [x] 2.1 Add a month-session helper that loads the connection and employee configuration, obtains the browser session once, and exposes the employee ID and a shared `SapClient`; verify tests assert one session acquisition and that the cookie reaches the client.
- [x] 2.2 Read the selected month through the session and group the returned entries by day while keeping the recorded and planned totals; verify `tests/sap-compare.test.ts` asserts the requested date range and a sorted `recordedDates` list for days with entries.
- [x] 2.3 Keep the comparison totals and per-day data available to the apply step without a second read; verify a month with entries on some days reports only those dates and unchanged totals.

## 3. Apply plan and reconciliation

- [x] 3.1 Add a pure `planApply(days, recordedDates)` helper in a new `src/import/apply.ts` returning writes, skipped days, and days above 24 h; verify unit tests cover a fully missing month, partially recorded days, a fully recorded month, exactly 24 h, and a day above 24 h.
- [x] 3.2 Add the apply runner that aborts before any POST when a day is invalid, otherwise posts one entry per write in date order and stops at the first rejection; verify tests assert the request count, payload date and hours, created totals, reported skips, and no update or delete method.
- [x] 3.3 Add the reconciliation helper that re-reads the month through the same session, sums recorded hours, and returns the SAP total, CSV total, difference, and match state; verify tests cover a match, a shortfall from skipped days, an overage, and a rejected read.
- [x] 3.4 Render the planned/created entries, skipped days, and reconciliation as compact togglable-color blocks; verify rendering tests cover apply, dry run, all-skipped, and a shortfall.

## 4. Import flow

- [x] 4.1 Parse `--dry-run` in the import entry point and pass the option into `runImport`; verify tests cover the flag, an unknown option, and the unchanged interactive entry point.
- [x] 4.2 Add an Apply / Dry run / Cancel selection after the comparison with Dry run as the default, bypassed by `--dry-run`; verify `tests/import-main.test.ts` covers all three choices, cancellation, and a missing-SAP-settings error.
- [x] 4.3 Wire the apply runner and, for dry run, report the plan without calling the client's create method; verify tests assert no POST on dry run and the expected created count on apply.
- [x] 4.4 Run the reconciliation after both apply and dry run and print the comparison; verify tests assert the SAP and CSV totals, the match state, and the error exit when reconciliation rejects.
- [x] 4.5 Update `README.md` with applying, `--dry-run`, skipped days, and the final comparison, and verify every documented command matches `package.json` and the usage text.

## 5. Integration checks

- [x] 5.1 Run `npm test` and verify every test passes.
- [x] 5.2 Run `npm run typecheck` and verify it reports no errors.
- [x] 5.3 Run `openspec validate apply-hours-to-sap --type change --strict` and verify it passes.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.

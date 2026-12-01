# Tasks

## 1. Insert totals and comparison

- [x] 1.1 Add an insert-totals value derived from `plan.writes` (hours via `totalHoursOf`, day count via `plan.writes.length`) and pass it to `renderComparison`; verify `tests/sap-compare.test.ts` covers recorded days and insert days.
- [x] 1.2 Compute `planApply` in `src/import/main.ts` immediately after the SAP read, before `renderComparison` and the save question; verify `tests/import-main.test.ts` asserts the comparison excludes recorded days (for example 7 h/1 day recorded, 152 h/19 days to insert).
- [x] 1.3 Count recorded SAP days from `recordedDates.length` instead of the raw entry count; verify a test with two SAP rows on one day reports 1 day.
- [x] 1.4 Build the save question from the insert totals; verify a test where one preview day is already recorded offers only the writable hours.
- [x] 1.5 Keep `PlannedTotals` (full preview) for `reconcileMonth` and verify the reconciliation test still compares against the preview total after the writable-total change.

## 2. SAP day wording

- [x] 2.1 Switch `renderApply`, `renderSubmit`, `renderUnsubmitted`, and the submit question in `main.ts` to `day`/`days`, leaving the Jira preview and `entryCount` untouched; verify the string assertions in `tests/apply.test.ts` and `tests/import-main.test.ts` pass.
- [x] 2.2 Fix the singular/plural grammar of the "saved before this run" message (`1 day ... was`, `2 days ... were`); verify both forms in a test.
- [x] 2.3 Update the SAP spinner and save-result messages to days; verify the run output in `tests/import-main.test.ts` matches.

## 3. Saved days without a counter

- [x] 3.1 Extend `counterOfResult` in `src/import/apply.ts` to read `d.results[0].Counter` in addition to `d.Counter`; verify `tests/apply.test.ts` resolves a nested counter without a re-read.
- [x] 3.2 Carry saved days that still have no counter in `ApplyResult` and render them as not submittable, with their hours; verify a test covers the batch-plus-read failure case.
- [x] 3.3 Keep `savedTargets` limited to counter-bearing days and assert the submit options report submittable days and the unsubmittable day separately instead of shrinking the total; verify in `tests/import-main.test.ts`.

## 4. Integration verification

- [x] 4.1 Run `npm run typecheck` and `npm test` and verify both succeed.
- [x] 4.2 Re-check the sample scenario (159 h preview, 7 h already recorded, 19 saved days) and verify the output matches the spec scenarios.

## Workflow follow-up

- Archive the change after review and verify the archived specs.

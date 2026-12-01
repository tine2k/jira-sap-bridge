# Design

## Context

See `proposal.md` for motivation and `specs/jira-timesheet-import/spec.md` for the required behavior.

The import already builds `planApply(preview.days, sap.comparison.recordedDates)` in `src/import/main.ts`, but it does so after rendering the comparison and asking the save question. The comparison and save prompt therefore use `PlannedTotals` derived from the whole Jira preview: `preview.totalHours` and `preview.entryCount` (worklog count). `sap-compare.ts` only knows the raw SAP row count as `recordedEntries`.

`applyPlan()` records a counter per saved day and re-reads a day when the batch omits it. `savedTargets()` emits a submit target only when a counter exists, so an unresolved day silently disappears from the submit options.

## Goals / Non-Goals

**Goals:**

- Show the comparison and save prompt from the writable days only.
- Keep the reconciliation target as the full preview total.
- Report SAP counts as days and Jira counts as entries/worklogs.
- Surface a saved day that has no submit counter instead of dropping it.

**Non-Goals:**

- Changing which days are written, the 24 h limit, or the semi-dry behavior.
- Reconciling against the writable subset.
- Changing the SAP payload, batch format, or configuration.
- Reworking submission to operate on days instead of counters.

## Decisions

### Derive insert totals from the apply plan

Compute `planApply` immediately after the SAP month read, before `renderComparison` and the save question. Introduce an `InsertTotals` value from `plan.writes`: hours via `totalHoursOf` and day count via `plan.writes.length`. Render the comparison with recorded totals plus `InsertTotals`, and build the save question from the same value.

Keep `PlannedTotals` (whole preview) solely for `reconcileMonth`, so the reconciliation still compares the post-save SAP total with the full preview total.

Alternatives considered:

- Change `preview.totalHours` itself: rejected, because the preview is Jira data and the month summary must stay 159 h.
- Compute insert totals inside `sap-compare.ts`: rejected, because the SAP layer would need the preview day list and the plan already lives in the import layer.

### Count SAP days from distinct dates

Add a day count to the comparison based on `recordedDates.length` rather than the raw `TimeEntry` row count. Use `plan.writes.length` for insert days and `plan.skipped.length` for skipped days.

Alternatives considered:

- Keep counting SAP rows and relabel them "days": rejected, because two SAP entries on one day would overcount days.

### Make counter extraction tolerant and report unresolved days

Extend `counterOfResult` to read both `data.d.Counter` and `data.d.results[0].Counter`, keep the existing per-day re-read, and add the saved days that still have no counter to `ApplyResult`. `renderApply` prints those days and their hours as not submittable. `savedTargets` continues to build only counter-bearing targets, so the submit batch stays valid.

Alternatives considered:

- Abort non-zero after a successful save: rejected, because the entries are already stored and the user should still see them.
- Silently omit the day: rejected, this is the current defect.
- Re-read the whole month to rebuild counters: deferred; the per-day re-read already covers the common case, and a full re-read would add a request to every save.

### Keep wording in display code

Change SAP-facing labels in `renderComparison`, `renderApply`, `renderSubmit`, `renderUnsubmitted`, and the submit question in `main.ts`. Leave the Jira preview table and `entryCount` untouched.

## Risks / Trade-offs

- **A skipped day with different SAP hours still produces a reconciliation difference** -> Intended; the spec requires comparing with the preview total so the mismatch stays visible.
- **A day with several SAP entries makes day and entry counts diverge** -> Display counts days, submission still targets counters; the report says days to match the user's mental model.
- **SAP may return a counter shape neither branch recognizes** -> The day is reported as unsubmittable instead of silently lost; the exact shape can be added to `counterOfResult` if it appears.
- **Many tests assert exact strings** -> Update the string assertions in `tests/sap-compare.test.ts`, `tests/import-main.test.ts`, and `tests/apply.test.ts` with the behavior changes.

## Migration Plan

No data or configuration migration. Existing SAP entries are read as before.

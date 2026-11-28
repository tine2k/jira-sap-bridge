# Proposal

## Why

A dry run proves what the import would write without touching SAP, but it cannot show whether a real write is accepted. Users who want that evidence currently have to apply the whole month and then correct mistakes. A limited write of a single day gives a safe middle ground: one real entry confirms the payload and session work, while the rest of the month stays untouched.

## What Changes

- Add a **Semi-dry run** choice to the apply question, alongside **Apply**, **Dry run**, and **Cancel**. It writes only the earliest preview day that is eligible for writing, then reports the remaining days as not written.
- Add a `--semi-dry-run` option to `npm run import` that selects the semi-dry run without asking whether to write, mirroring `--dry-run`.
- Keep the existing apply rules for the single written day: days already recorded in SAP are skipped, and a day above 24 hours aborts before any create request.
- Re-read SAP and reconcile the recorded total against the preview total after the semi-dry run, exactly as after Apply and Dry run, so both the inserted day and the still-missing hours are visible.
- Reject `--dry-run` together with `--semi-dry-run` as a usage error instead of silently picking one.
- Update the README and the affected specification delta.

## Capabilities

### New Capabilities

<!-- None. -->

### Modified Capabilities

- `jira-timesheet-import`: the apply step gains a semi-dry run that writes only the first eligible day, both from the prompt and from the command line.
- `sap-timesheet`: the import may create the single semi-dry entry after that confirmation, still without updating or deleting an existing entry.

## Impact

- `src/import/main.ts`: parse `--semi-dry-run`, offer the new select choice, and limit the plan to one write for the semi-dry action.
- `src/import/apply.ts`: carry the semi-dry action through the apply display so the report distinguishes planned, partially written, and fully written days.
- `tests/import-main.test.ts`, `tests/apply.test.ts`: cover the argument parsing, the single-day write plan, skip/invalid-day handling, and the semi-dry report.
- `README.md`: document the semi-dry run and its CLI option.
- No new dependencies and no change to the SAP client or entry payload.

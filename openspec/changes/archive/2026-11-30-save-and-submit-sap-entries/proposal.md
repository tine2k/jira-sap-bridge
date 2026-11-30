# Proposal

## Why

The import currently creates SAP CATS entries with `ReleaseTimeEntry` blank, so every written day stays in status `10` (saved, not submitted). SAP requires the week's entries to be submitted for approval before they reach the approver and the downstream process. Today that means opening *Manage My Timesheet* and submitting manually, and forgetting it blocks project closing with "There are still working times not yet submitted or awaiting approval".

## What Changes

- Rename the write step from **Apply** to **Save** throughout the prompts, reports, README, and specs.
- Save the whole month unreleased in one OData `$batch` changeset: a rejected operation saves no day at all.
- After saving, ask whether to **submit** the saved entries for approval, defaulting to No.
- When the selected month already contains status-`10` entries from before the run, offer a choice:
  - submit the whole month (all status-`10` entries in the selected month), or
  - submit only the entries created by this run, or
  - keep everything saved.
- Submit in one OData `$batch` changeset by updating the selected entries with `TimeEntryOperation: "U"` and `ReleaseTimeEntry: "X"`; a rejected update submits no entry at all. The save and submit steps remain separate batches.
- Never update status `20`/`30` entries and never touch rejected entries.
- Warn at the end of the SAP phase when the selected month still holds status-`10` entries, listing how many and their hours.
- A failed batch leaves the step all-or-nothing, reports the failure, re-reads the month to show what SAP actually holds, and exits non-zero.
- Semi-dry run keeps its current meaning: save one day unreleased, submit nothing. Dry run still saves and submits nothing.
- Use "saved" and "submitted" in all output, for example `Saved 3 entries · 24 h`, `Submitted 3 entries`, `Still saved, not submitted: 2 entries · 8 h`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `sap-timesheet`: entries are saved unreleased, and a new requirement covers submitting saved entries for approval by updating them.
- `jira-timesheet-import`: the Apply step becomes Save; a submit step, the whole-month/just-inserted choice, the unsubmitted warning, and the save/submit wording are added.

## Impact

- `src/sap/entry.ts`: save payload stays unreleased; add a submit payload builder.
- `src/sap/client.ts`: add an OData `$batch` multipart builder and response parser, plus bulk create and bulk release writes.
- `src/import/apply.ts`: save all days in one batch, collect entry keys, submit the selected entries in one batch, report counts and hours, and re-read after a failed batch.
- `src/import/sap-month.ts` / `src/import/sap-compare.ts`: expose the month's status-`10` entries from the initial read and the submit operation.
- `src/import/main.ts`: rename the write prompt, add the submit prompt and whole-month choice, add the final unsubmitted warning.
- `README.md`, `openspec/specs/*`, and tests updated for the new wording and flow.
- The exact release update fields and the tenant's batch atomicity still need confirmation against the tenant before the write path is considered done.

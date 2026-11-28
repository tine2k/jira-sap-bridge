# Proposal

## Why

The monthly import still ends with a read-only comparison, so filing the reviewed hours in SAP remains a separate manual step. Users also need a safe way to rehearse the write and to confirm afterwards that SAP holds exactly the hours from the export.

## What Changes

- After the comparison, ask whether to apply all preview hours to SAP, offering **Apply**, **Dry run**, and **Cancel**.
- On apply, create one SAP CATS entry per preview day using the aggregated day hours and note plus the configured entry profile and assignment fields.
- Skip days that already have SAP entries for the selected month and report each skipped day instead of writing a duplicate.
- Abort the whole write before any POST when a preview day totals more than 24 hours, because SAP cannot store it as one entry.
- Add a `--dry-run` option to `npm run import`. A dry run prints the entries that would be created and the days that would be skipped, and never writes to SAP.
- After the apply or dry run finishes, re-read the selected month from SAP, sum the recorded hours, and compare that total with the CSV total, reporting the difference.
- Keep update and delete out of scope. The tool never modifies or deletes an existing SAP entry.
- Update the README and the affected specification deltas.

## Capabilities

### New Capabilities

<!-- None. -->

### Modified Capabilities

- `jira-timesheet-import`: the import gains an interactive apply step, a dry run, skipped-day handling, and a post-write reconciliation against the CSV total.
- `sap-timesheet`: creating entries is no longer limited to one entry per invocation; the import may create one entry per day in a single run while still never updating or deleting entries.

## Impact

- `src/import/main.ts`: argument parsing for `--dry-run`, the apply/dry-run prompt, and the final reconciliation output.
- New `src/import/apply.ts`: decide which days to write or skip, create the entries, and verify the resulting month total.
- `src/import/sap-compare.ts`: retain per-day SAP entries so the apply step can skip days that are already recorded.
- `src/config.ts` and `src/sap/entry.ts`: reuse the entry payload for imported days without requiring `ENTRY_DATE` or `ENTRY_HOURS`.
- `tests/`: cover plan/skip/invalid-day decisions, dry-run behavior, write failures, and the final total comparison.
- `README.md`: document applying, dry running, skipped days, and the reconciliation.
- No new dependencies and no changes to the standalone `timesheet` add/read commands.

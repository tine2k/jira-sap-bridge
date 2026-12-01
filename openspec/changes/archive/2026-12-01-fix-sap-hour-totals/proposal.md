# Proposal

## Why

The workflow reports the whole Jira preview as the hours it "would insert" and to save, even though days already recorded in SAP are skipped. A real run showed `Import would insert: 159 h across 73 entries` and `Save 159 h to SAP`, but only `152 h` across `19` SAP days were written. The mismatch makes the comparison and the save prompt misleading.

SAP-facing counts are also labelled "entries", while the import writes one SAP entry per day and usually collapses several Jira worklogs into that one entry. In the same run a saved day whose SAP counter could not be resolved was silently dropped from the submit options, so the offered totals (`19 entries · 150 h`) did not match the saved totals (`19 entries · 152 h`).

## What Changes

- Compute the writable plan right after the SAP month read and use it for the comparison and the save prompt, so "would insert" and "Save" report only days SAP does not already hold.
- Report SAP-facing counts as days (`SAP recorded`, `would insert`, saved, skipped, submit, submitted, still saved), keeping Jira worklog counts as entries.
- Widen SAP counter extraction to the response shapes SAP can return; when a saved day still has no counter, report it explicitly instead of silently removing its hours from the submit totals.
- Fix the singular/plural grammar of the "saved before this run" message.
- Keep the reconciliation target as the full preview total, so a skipped day with different SAP hours still surfaces as a difference.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `jira-timesheet-import`: the SAP comparison reports writable hours and days; the save prompt and report use writable days; submit and unsubmitted warnings count days; a new requirement covers saved days without a submit counter; reconciliation wording states the preview-total target.

## Impact

- `src/import/main.ts`, `src/import/sap-compare.ts`, `src/import/apply.ts`, `src/import/sap-month.ts`
- `tests/sap-compare.test.ts`, `tests/import-main.test.ts`, `tests/apply.test.ts`
- No configuration, API, or dependency changes.

# Proposal

## Why

SAP rejects a time entry whose `LTXA1` short text exceeds 40 characters with `/IWCOR/CX_DS_EDM_FACET_ERROR`. The import caps notes at 255 characters, so a note that passes the preview fails only when the create request reaches SAP. `LTXA1` is `CHAR 40` (`CATSDB-LTXA1`, data element `CATSSHORTT`), so 255 is the wrong limit.

## What Changes

- Cap the aggregated day note at 40 characters instead of 255, so the preview truncates exactly what SAP will accept.
- Keep the existing truncation behavior: whole issue-key segments are kept, a first segment that is too long is cut with `...`, and omitted keys still produce the `truncated-note` preview warning.
- Add a regression test using a note like the one SAP rejected, asserting the payload note length is at most 40.

## Capabilities

### New Capabilities

<!-- None. -->

### Modified Capabilities

<!-- None. The `jira-timesheet-import` spec already requires truncating at the SAP note length limit; only the constant was wrong. -->

## Impact

- `src/jira/aggregate.ts`: `NOTE_MAX_LENGTH` changes from 255 to 40.
- `tests/aggregate.test.ts`: add a regression test for the 40-character cap.
- `tests/preview.test.ts`: existing truncation-warning coverage is expected to keep passing.
- No API, dependency, or configuration changes.

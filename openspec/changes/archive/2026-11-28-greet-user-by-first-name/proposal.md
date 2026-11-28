# Proposal

## Why

The import opens with a generic `Jira hours -> SAP preview` intro, so nothing on screen says whose worklogs are about to be read and written to SAP. Jira already identifies the token owner through `/rest/api/2/myself`, so a greeting can make that visible before the first prompt, when it is still cheap to stop.

## What Changes

- Read the Jira identity once at startup, before the month confirmation, and derive a greeting name from `displayName`.
- Greet with the second whitespace-separated token of `displayName` (`"Maier-Moessner Martin"` → `Martin`). A display name with a single token is used whole (`"Martin"` → `Martin`). A missing or blank `displayName` produces no greeting and the current ungreeted intro.
- Compose the greeting in a spinner immediately after the intro: `Reading Jira identity`, then `Hello, <name>.`, then the existing month confirmation.
- Fail fast when the identity read fails, using the existing Jira error reporting, before the user is asked anything.
- Split the identity read out of the Tempo worklog read so `/myself` is requested once per run instead of twice.
- **BREAKING (spec-level)**: one read-only Jira request now precedes the month confirmation. The existing "no request before confirmation" requirement is amended to permit exactly that request and still forbid the worklog search.

## Capabilities

### New Capabilities

<!-- None: this only changes behavior of an existing capability. -->

### Modified Capabilities

- `jira-timesheet-import`: adds a greeting requirement, narrows the pre-confirmation rule from "no Jira request" to "no worklog search request", and extends the failure requirement to cover the identity read.

## Impact

- `src/jira/tempo.ts`: split `fetchIdentity` from `fetchMonthWorklogs`; `WorklogReadResult` is unchanged.
- `src/import/main.ts`: read identity before the intro's spinner, greet, pass the identity into the worklog read; add a `fetchIdentity` dependency.
- `tests/tempo.test.ts` and `tests/import-main.test.ts`: the worklog read no longer performs the identity lookup, and every injected `runImport` call must supply the identity so tests never load Jira configuration.
- No new dependencies, no `JIRA_*` or `.env` changes, no SAP changes.

# Proposal

## Why

The monthly import depends on a CSV file that the user has to download from Tempo by hand, then pick from a directory with a filename that encodes the person and month. Tempo DC exposes the same worklogs over a REST endpoint, so the hours can be read directly with a personal access token and the manual download, the file discovery, and the filename parsing can all go away.

## What Changes

- Read the month's worklogs from Tempo DC (`POST /rest/tempo-timesheets/4/worklogs/search`) authenticated with a Jira Data Center personal access token, instead of reading a CSV export.
- Derive the month from the existing default-month rule (days 1–10: previous month, days 11–31: current month) and ask the user to confirm the month **before** any Jira request. The preview table replaces the export picker.
- **BREAKING** Remove the CSV path entirely: export discovery, the export picker, filename identity, the greeting, `JIRA_EXPORT_DIR`, and the `csv-parse` dependency.
- **BREAKING** Remove the `Issue summary` fallback: a worklog with an empty comment contributes only its issue key to the day's note.
- **BREAKING** Remove the outside-month guard and its warning; the requested range is authoritative and rows are no longer flagged or excluded for falling outside it.
- Keep the preview, warnings, SAP comparison, apply, skip-recorded-days, 24 h limit, dry run, and reconciliation behaviour unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `jira-timesheet-import`: the source changes from a downloaded CSV to Tempo DC read directly with a PAT. Requirements for export discovery, filename identity, CSV parsing, work-date/period interpretation, export-directory configuration, and file-based month selection are removed. New requirements cover the Jira connection, the confirmation before access, and the read itself. The daily aggregation requirement loses the `Issue summary` fallback, and the preview-warning requirement loses the outside-month warning.

## Impact

- Code: `src/jira/csv.ts`, `src/jira/filename.ts`, `src/jira/fields.ts`, `src/import/config.ts`, and `src/import/discover.ts` are deleted. `src/jira/types.ts`, `src/jira/aggregate.ts`, `src/jira/preview.ts`, `src/import/month.ts`, and `src/import/main.ts` change. New `src/jira/config.ts` and `src/jira/tempo.ts`.
- Config: `JIRA_HOST` and `JIRA_PAT` replace `JIRA_EXPORT_DIR`.
- Dependencies: `csv-parse` removed.
- Tests: `csv`, `filename`, `discover`, and `import-config` suites deleted; `aggregate`, `preview`, `summary`, `month`, and `import-main` reworked; new `tempo` suite with a stubbed `fetch`.
- Docs and fixtures: `README.md` and `.env.example` updated, `csv-sample/` removed.
- Unaffected: all SAP code, `src/sap/*`, `src/import/{apply,sap-month,sap-compare,summary}.ts`, and the `timesheet` CLI.

# Proposal

## Why

The import currently makes the user copy data SAP already owns into `.env`: `EMPLOYEE_ID` (the personnel number) and `ENTRY_EXTRA_DATA_FIELDS` (the accounting assignment). After the browser login, SAP already scopes every read to the signed-in employee and holds that employee's task assignment. The duplicated settings go stale when the project changes or a new employee runs the tool, and they block first-time use.

## What Changes

- Drop the `Pernr` filter from SAP time-entry reads. The service scopes reads to the authenticated employee and returns the real `Pernr` in every entry.
- Discover the personnel number from the month read. When the selected month has no SAP entries, use one read-only lookback to find a historical entry. If SAP holds no entries at all, fail with a clear message; there is no environment fallback.
- Read `WorkListCollection` for the discovered employee and take the accounting assignment (`SEBELP`, `SEBELN`, `RPROJ`, `POSID`) from the returned task's `TimeEntryDataFields`.
  - One task: use it silently and show it before writing.
  - Several tasks: ask the user to choose after the apply choice, so a dry run is never prompted.
- Remove `EMPLOYEE_ID` and `ENTRY_EXTRA_DATA_FIELDS` from the configuration, `.env.example`, and README. **BREAKING** for existing `.env` files; the values are ignored.
- Keep `ENTRY_PROFILE` unchanged; SAP also exposes it, but removing it is a separate decision.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `sap-timesheet`: the entry write no longer uses configured employee and assignment values; it resolves them from the authenticated session and the employee's work list, and asks when more than one task exists.
- `jira-timesheet-import`: the SAP comparison reads the authenticated employee's entries instead of the `EMPLOYEE_ID` entries, and the required-settings rule no longer names `EMPLOYEE_ID`.

## Impact

- `src/config.ts`: remove `loadEmployeeConfig` and the employee/assignment fields from `loadImportEntryConfig`.
- `src/sap/client.ts`: read without a `Pernr` filter and expose the returned `Pernr`; add the work-list read.
- `src/import/sap-compare.ts`, `src/import/sap-month.ts`, `src/import/apply.ts`: carry the discovered employee and selected assignment instead of configuration values.
- `src/import/main.ts`: report the new resolution failures and prompt for a task when several exist.
- `tests/`: config, client, sap-compare, sap-month, apply, and import-main cases.
- `.env.example`, `README.md`: remove the two settings.
- Specs `sap-timesheet` and `jira-timesheet-import`.

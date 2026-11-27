# Proposal

## Why

The tool greets the user twice: once on startup before the export picker and again in the preview summary header. The startup greeting already establishes who is running the import, so the second greeting is redundant noise in the summary output.

## What Changes

- Remove the `Hi <first name> 👋` greeting from the preview summary header in `src/import/summary.ts`.
- Remove the person's name from the summary header as well, leaving the entry count, day count, and total hours.
- Keep the startup greeting in `src/import/main.ts` unchanged.
- Remove the now-unused `firstName` and `person` fields from the preview model if nothing else reads them.
- Update the README preview transcript so the summary header shows no greeting and no person name.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `jira-timesheet-import`: the person identity requirement no longer states that the preview addresses the user by first name, and the preview summary no longer shows the person's name; the startup greeting requirement is unchanged.

## Impact

- `src/import/summary.ts`: summary header layout.
- `src/jira/preview.ts`: drops the unused `firstName` and `person` fields and the `firstNameFromName` import.
- `tests/summary.test.ts`: drop the greeting and person-name assertions from the summary test.
- `README.md`: preview transcript.
- No SAP, parsing, or dependency changes. The preview remains read-only.

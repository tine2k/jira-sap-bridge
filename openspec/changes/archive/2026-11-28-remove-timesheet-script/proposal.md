# Proposal

## Why

The project now has a single real workflow: `npm run import`, which reads Jira Tempo worklogs and applies them to SAP. The older `npm run timesheet` CLI (`add` and `read`) is no longer part of that workflow, keeps a second configuration path and command surface alive, and makes the project look like it has two entry points. Removing it leaves one script whose behavior matches how the tool is actually used.

## What Changes

- Remove the `timesheet` npm script and `src/cli.ts`, which provided `add` and `read`.
- Remove the add/read configuration path: `loadConfig`, `loadAddConfig`, `AddEntryConfig`, `Config`, and the `ENTRY_DATE`, `ENTRY_HOURS`, and `ENTRY_NOTE` settings.
- Remove the date helper used only by the deleted CLI (`parseODataDate`); keep the helpers the import uses.
- Update tests so the remaining configuration and date helpers are still covered, without the removed add/read cases.
- Update the README and `.env.example` to describe only the import flow.
- Remove the orphaned `data/timesheet.example.csv` sample and its `.gitignore` exception.
- **BREAKING** for anyone invoking `npm run timesheet`: the command no longer exists. Use `npm run import` instead.
- Shared SAP pieces (`SapClient`, `buildEntryPayload`, browser login, connection/employee/import entry configuration) stay, because the import reads, applies, and reconciles through them.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `sap-timesheet`: remove the `add` and `read` requirements and reword the interactive-authentication requirement so it describes the monthly import instead of the removed commands. The import's daily-entry requirement is unchanged.

## Impact

- `package.json` (remove the `timesheet` script).
- `src/cli.ts` (deleted), `src/config.ts`, `src/date.ts`, and their tests (`tests/config.test.ts`, `tests/date.test.ts`, `tests/helpers.ts`, `tests/entry.test.ts`).
- `README.md`, `.env.example`, `.gitignore`, and `data/timesheet.example.csv`.
- No change to `npm run import` behavior or to the Jira/Tempo/SAP requests it already sends.

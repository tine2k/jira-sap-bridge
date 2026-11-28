# Tasks

## 1. Remove the CLI entry point and npm script

- [x] 1.1 Delete `src/cli.ts` and remove the `timesheet` script from `package.json`; verify `npm run` no longer lists `timesheet` and `npm run typecheck` still passes.
- [x] 1.2 Confirm the import does not import anything from `src/cli.ts`; verify `npm test` still runs.

## 2. Remove the add/read configuration path

- [x] 2.1 In `src/config.ts`, remove `AddEntryConfig`, `Config`, `loadAddConfig`, `loadConfig`, and the now-unused `validateCalendarDate` import; verify `npm run typecheck` passes.
- [x] 2.2 In `src/date.ts`, remove `parseODataDate`; verify `npm run typecheck` passes and `grep -R "parseODataDate" src` returns nothing.

## 3. Update the remaining tests

- [x] 3.1 In `tests/config.test.ts`, drop the `loadConfig`/`loadAddConfig` cases and the `ENTRY_DATE`/`ENTRY_HOURS` fixture values, keeping the connection, employee, and import entry tests; verify `npm test` passes.
- [x] 3.2 In `tests/date.test.ts`, remove the `parseODataDate` test and import; verify `npm test` passes.
- [x] 3.3 In `tests/helpers.ts`, remove `addConfig` and the `AddEntryConfig` import; update `tests/entry.test.ts` to use inline entry values; verify `npm test` passes.

## 4. Update docs and environment template

- [x] 4.1 In `README.md`, remove the `add`/`read` command sections, the `timesheet` examples, and the `ENTRY_DATE`/`ENTRY_HOURS`/`ENTRY_NOTE` rows; describe only `npm run import`.
- [x] 4.2 In `.env.example`, remove `ENTRY_DATE`, `ENTRY_HOURS`, and `ENTRY_NOTE` while keeping `EMPLOYEE_ID`, `ENTRY_PROFILE`, and `ENTRY_EXTRA_DATA_FIELDS`; verify the remaining settings match the import's configuration.
- [x] 4.3 Check `README.md` and `.env.example` for leftover `npm run timesheet` or `add`/`read` references; verify no stale command guidance remains.

## 5. Remove the orphaned sample data

- [x] 5.1 Delete `data/timesheet.example.csv` and its `!data/timesheet.example.csv` exception in `.gitignore`; verify `git status` shows the deletion and the remaining `.gitignore` still ignores real CSV exports.

## 6. Final verification

- [x] 6.1 Run `npm test` and `npm run typecheck`; verify both pass.
- [x] 6.2 Run `grep -R "timesheet" src package.json`; verify no reference to the removed CLI remains.

## Workflow follow-up

- Archive the change after review.
- Commit the implementation and archived change.

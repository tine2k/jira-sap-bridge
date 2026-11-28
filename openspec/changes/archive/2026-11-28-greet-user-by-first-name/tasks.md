# Tasks

## 1. Jira identity read

- [x] 1.1 Add a `JiraIdentity` type and a pure `greetingNameOf(displayName): string | null` to `src/jira/tempo.ts`, implementing trim, whitespace split, second part when two or more parts exist, the whole value for one part, and `null` for absent/blank. Verify with unit tests in `tests/tempo.test.ts` covering `Maier-Moessner Martin` -> `Martin`, `Jan van der Berg` -> `van`, `Martin` -> `Martin`, `"  Martin  "` -> `Martin`, and `""`/absent -> `null`.
- [x] 1.2 Add `fetchIdentity(config, fetchImpl?)` to `src/jira/tempo.ts`, performing `GET /rest/api/2/myself` and returning `{ workerKey, displayName }`, keeping the existing "did not return a user key" rejection. Verify with `fakeFetch` tests asserting the request URL and method, a successful result, and the rejection message for a response without `key`.
- [x] 1.3 Change `fetchMonthWorklogs` to take the resolved identity instead of calling `/myself`, and keep `WorklogReadResult` as `{ rows, warnings }`. Verify `tests/tempo.test.ts` passes with only the search request recorded and no `/myself` call inside the worklog read.

## 2. Greeting in the import flow

- [x] 2.1 Add `fetchIdentity` to `ImportDependencies` in `src/import/main.ts`, resolve `loadJiraConfig` once when either Jira dependency is absent, and pass the resolved identity into the default `fetchWorklogs`. Verify `npm run typecheck` passes and the default path still builds `fetchMonthWorklogs` with a config-derived identity.
- [x] 2.2 In `runImport`, read the identity after `ui.intro` using a `Reading Jira identity` spinner, stop it with `Hello, <name>.` or `Connected to Jira.` when `greetingNameOf` returns `null`, and keep the month confirmation unchanged after it. Verify `tests/import-main.test.ts` shows the greeting spinner stop before the first confirm call.
- [x] 2.3 Report an identity failure through the existing `reportJiraError` and return `EXIT_ERROR` before the month confirmation is asked. Verify with a test that injects a throwing `fetchIdentity` and asserts `EXIT_ERROR`, an error log entry, and zero confirm calls.
- [x] 2.4 Update `tests/import-main.test.ts` so the shared UI/dependency helper supplies `fetchIdentity` and every `runImport` call site injects it, then verify the suite passes with no `JIRA_HOST`/`JIRA_PAT` set.
- [x] 2.5 Update the `README.md` description of the Jira read to state that the identity lookup happens before the month confirmation and that the greeting comes from `displayName`. Verify the documented request sequence matches the code.

## 3. Integration check

- [x] 3.1 Run `npm run typecheck` and `npm test` and verify both pass with no skipped tests.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Commit the working tree, including the archived change directory, with a message describing the greeting change.
